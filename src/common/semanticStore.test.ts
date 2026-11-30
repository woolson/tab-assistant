import assert from 'node:assert/strict'
import test from 'node:test'
import { IndexedSemanticStore, semanticStorageIssue } from './semanticStore.ts'

test('index opening reports only the safe native error and does not cache a rejected connection', async t => {
  const previous = globalThis.indexedDB
  let opens = 0
  ;(globalThis as any).indexedDB = { open: (...args: unknown[]) => {
    opens++; assert.equal(args.length, 1, 'opening an existing newer index must not request a version downgrade')
    throw new DOMException('browser blocked https://private.example/', 'SecurityError')
  } }
  t.after(() => { (globalThis as any).indexedDB = previous })
  const store = new IndexedSemanticStore()
  for (let attempt = 0; attempt < 2; attempt++) await assert.rejects(store.read(), error => {
    assert.deepEqual(semanticStorageIssue(error, 'read'), { operation: 'open', name: 'SecurityError' })
    assert.doesNotMatch(String(error), /private\.example/)
    return true
  })
  assert.equal(opens, 2)
})

test('a stale index connection is reopened once and its records remain readable', async t => {
  const previous = globalThis.indexedDB
  let opens = 0, closes = 0, stale = true
  const record = { item: { key: 'tab:1', id: '1', kind: 'tab', title: '发布', url: 'https://work.example/' }, model: 'test', document: '发布' }
  ;(globalThis as any).indexedDB = { open: () => {
    opens++
    const result = { version: 3, close: () => { closes++ }, objectStoreNames: { contains: () => true }, transaction: () => ({ objectStore: () => ({
      keyPath: 'item.key', getAll: () => {
        if (stale) { stale = false; throw new DOMException('closed', 'InvalidStateError') }
        const request: any = { result: [record, { item: null }] }
        queueMicrotask(() => request.onsuccess())
        return request
      },
    }) }) }
    const request: any = { result }
    queueMicrotask(() => request.onsuccess())
    return request
  } }
  t.after(() => { (globalThis as any).indexedDB = previous })
  const store = new IndexedSemanticStore()
  assert.deepEqual(await store.read(), [record])
  assert.equal(opens, 2)
  assert.equal(closes, 1)
})

test('upgrading an existing index retains documents and records update time with a deletion', async t => {
  const previous = globalThis.indexedDB
  const record = { item: { key: 'tab:1', id: '1', kind: 'tab', title: '发布', url: 'https://work.example/' }, model: 'test', document: '发布' }
  const documents = new Map([[record.item.key, record]])
  const metadata = new Map<string, number>()
  const opens: Array<number | undefined> = []
  let version = 1
  const stores = new Set(['documents'])
  const result = {
    get version() { return version },
    close() {},
    objectStoreNames: { contains: (name: string) => stores.has(name) },
    createObjectStore(name: string) { assert.ok(['metadata', 'pageContents'].includes(name)); stores.add(name) },
    transaction(scope: string | string[], mode?: string) {
      const transaction = {
        oncomplete: () => {},
        objectStore(name: string) {
          assert.ok([scope].flat().includes(name))
          return name === 'documents' ? {
            keyPath: 'item.key',
            getAll: () => success(Array.from(documents.values())),
            delete: (key: string) => documents.delete(key),
            clear: () => documents.clear(),
          } : {
            get: (key: string) => success(metadata.get(key)),
            put: (value: number, key: string) => metadata.set(key, value),
          }
        },
      }
      if (mode === 'readwrite') queueMicrotask(() => transaction.oncomplete())
      return transaction
    },
  }
  function success<T>(value: T) {
    const request = { result: value, onsuccess: () => {} }
    queueMicrotask(() => request.onsuccess())
    return request
  }
  ;(globalThis as any).indexedDB = { open: (_name: string, requested?: number) => {
    opens.push(requested)
    const request = { result, transaction: result.transaction('documents'), onupgradeneeded: () => {}, onsuccess: () => {} }
    queueMicrotask(() => {
      if (requested && requested > version) { version = requested; request.onupgradeneeded() }
      request.onsuccess()
    })
    return request
  } }
  t.after(() => { (globalThis as any).indexedDB = previous })
  const store = new IndexedSemanticStore()
  assert.deepEqual(await store.read(), [record])
  assert.deepEqual(opens, [undefined, 2])
  assert.ok(stores.has('pageContents'))
  assert.equal(await store.readLastUpdatedAt(), undefined)
  await store.write([], ['tab:1'], 1234)
  assert.deepEqual(await store.read(), [])
  assert.equal(await store.readLastUpdatedAt(), 1234)
  await store.clear()
  assert.equal(await store.readLastUpdatedAt(), 1234, 'starting a rebuild keeps the previous successful update time')
})

test('storage diagnostics reject unknown names and never contain native error messages', () => {
  assert.deepEqual(semanticStorageIssue({ name: 'private-title-or-url', message: 'secret' }, 'write'), { operation: 'write', name: 'UnknownError' })
  assert.deepEqual(semanticStorageIssue(new DOMException('secret', 'QuotaExceededError'), 'write'), { operation: 'write', name: 'QuotaExceededError' })
})
