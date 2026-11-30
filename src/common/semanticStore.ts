import { SEMANTIC_DATABASE, type SemanticStorageIssue } from './semanticSearch'
import type { QuickSearchItem } from './quickSearch'
import { pageContentAllowed, type IndexedPageContent, type PageIndexGrant } from './pageIndex'

export interface SemanticRecord { item: QuickSearchItem; document: string; model: string; vector?: Float32Array }
export interface SemanticStore {
  read(): Promise<SemanticRecord[]>
  readLastUpdatedAt(): Promise<number | undefined>
  write(records: SemanticRecord[], removed?: string[], lastUpdatedAt?: number): Promise<void>
  clear(): Promise<void>
}

export interface PageIndexStore {
  readPageContents(): Promise<IndexedPageContent[]>
  writePageContents(records: IndexedPageContent[], removed?: string[]): Promise<void>
  prunePageContents(grants: PageIndexGrant[]): Promise<void>
}

const METADATA_STORE = 'metadata'
const PAGE_CONTENT_STORE = 'pageContents'
const LAST_UPDATED_AT = 'lastUpdatedAt'

const ERROR_NAMES = new Set(['Error', 'TypeError', 'UnknownError', 'SecurityError', 'InvalidStateError', 'NotFoundError', 'ConstraintError', 'DataError', 'DataCloneError', 'AbortError', 'TransactionInactiveError', 'QuotaExceededError', 'VersionError', 'ReadOnlyError', 'InvalidAccessError', 'NotSupportedError', 'TimeoutError', 'BlockedError'])
class SemanticStorageFailure extends Error {
  issue: SemanticStorageIssue
  constructor(operation: SemanticStorageIssue['operation'], error: unknown) {
    super('semantic-storage'); Object.setPrototypeOf(this, new.target.prototype)
    const name = error && typeof error === 'object' && 'name' in error ? String((error as Error).name) : ''
    this.issue = { operation, name: ERROR_NAMES.has(name) ? name : 'UnknownError' }
  }
}
/** Preserve the native error category without exposing its message or any browsing data. */
export function semanticStorageIssue(error: unknown, operation: SemanticStorageIssue['operation']): SemanticStorageIssue {
  return error instanceof SemanticStorageFailure ? error.issue : new SemanticStorageFailure(operation, error).issue
}

export class IndexedSemanticStore implements SemanticStore, PageIndexStore {
  private database?: Promise<IDBDatabase>
  private connection?: IDBDatabase
  private invalidate(database = this.connection) {
    database?.close()
    if (database === this.connection) { this.connection = undefined; this.database = undefined }
  }
  private connect(version?: number, repaired = false): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      let request: IDBOpenDBRequest
      try { request = version === undefined ? indexedDB.open(SEMANTIC_DATABASE) : indexedDB.open(SEMANTIC_DATABASE, version) }
      catch (error) { reject(new SemanticStorageFailure('open', error)); return }
      let settled = false, blocked = false
      const fail = (error: unknown) => {
        if (settled) return
        settled = true; clearTimeout(timer); reject(new SemanticStorageFailure('open', error))
      }
      const timer = setTimeout(() => fail(new DOMException('Index could not open', blocked ? 'BlockedError' : 'TimeoutError')), 3000)
      request.onblocked = () => { blocked = true }
      request.onupgradeneeded = () => {
        if (settled) { request.transaction?.abort(); return }
        try {
          const database = request.result
          if (database.objectStoreNames.contains('documents') && request.transaction!.objectStore('documents').keyPath !== 'item.key') {
            database.deleteObjectStore('documents')
            if (database.objectStoreNames.contains(METADATA_STORE)) request.transaction!.objectStore(METADATA_STORE).delete(LAST_UPDATED_AT)
          }
          if (!database.objectStoreNames.contains('documents')) database.createObjectStore('documents', { keyPath: 'item.key' })
          if (!database.objectStoreNames.contains(METADATA_STORE)) database.createObjectStore(METADATA_STORE)
          if (!database.objectStoreNames.contains(PAGE_CONTENT_STORE)) database.createObjectStore(PAGE_CONTENT_STORE, { keyPath: 'key' })
        } catch (error) { request.transaction?.abort(); fail(error) }
      }
      request.onerror = () => fail(request.error)
      request.onsuccess = () => {
        const database = request.result
        if (settled) { database.close(); return }
        let valid = false
        try { valid = database.objectStoreNames.contains('documents') && database.objectStoreNames.contains(METADATA_STORE) &&
          database.objectStoreNames.contains(PAGE_CONTENT_STORE) && database.transaction('documents').objectStore('documents').keyPath === 'item.key' }
        catch (error) { database.close(); fail(error); return }
        if (!valid) {
          database.close(); settled = true; clearTimeout(timer)
          if (repaired) reject(new SemanticStorageFailure('open', new DOMException('Invalid index schema', 'NotFoundError')))
          else this.connect(database.version + 1, true).then(resolve, reject)
          return
        }
        settled = true; clearTimeout(timer)
        this.connection = database
        database.onversionchange = database.onclose = () => this.invalidate(database)
        resolve(database)
      }
    })
  }
  private open(): Promise<IDBDatabase> {
    if (!this.database) this.database = this.connect().catch(error => { this.database = undefined; throw error })
    return this.database
  }
  private async access<T>(operation: SemanticStorageIssue['operation'], action: (database: IDBDatabase) => Promise<T>, retried = false): Promise<T> {
    try { return await action(await this.open()) }
    catch (error) {
      const issue = semanticStorageIssue(error, operation)
      if (!retried && issue.operation !== 'open' && ['InvalidStateError', 'TransactionInactiveError', 'NotFoundError', 'AbortError'].includes(issue.name)) {
        this.invalidate(); return this.access(operation, action, true)
      }
      throw error instanceof SemanticStorageFailure ? error : new SemanticStorageFailure(operation, error)
    }
  }
  async read(): Promise<SemanticRecord[]> {
    return this.access('read', database => new Promise((resolve, reject) => {
      const request = database.transaction('documents').objectStore('documents').getAll()
      request.onsuccess = () => resolve((request.result as SemanticRecord[]).filter(record =>
        record && typeof record.item?.key === 'string' && typeof record.item.id === 'string' && typeof record.item.title === 'string' && typeof record.item.url === 'string' &&
        ['tab', 'bookmark', 'history'].includes(record.item.kind) && typeof record.document === 'string' && typeof record.model === 'string'))
      request.onerror = () => reject(new SemanticStorageFailure('read', request.error))
    }))
  }
  async readLastUpdatedAt(): Promise<number | undefined> {
    return this.access('read', database => new Promise((resolve, reject) => {
      const request = database.transaction(METADATA_STORE).objectStore(METADATA_STORE).get(LAST_UPDATED_AT)
      request.onsuccess = () => {
        const value = request.result
        resolve(typeof value === 'number' && value > 0 && Number.isFinite(new Date(value).getTime()) ? value : undefined)
      }
      request.onerror = () => reject(new SemanticStorageFailure('read', request.error))
    }))
  }
  private async mutate(operation: 'write' | 'clear', apply: (transaction: IDBTransaction) => void,
    stores = ['documents', METADATA_STORE]): Promise<void> {
    return this.access(operation, database => new Promise((resolve, reject) => {
      const transaction = database.transaction(stores, 'readwrite')
      transaction.oncomplete = () => resolve()
      transaction.onerror = transaction.onabort = () => reject(new SemanticStorageFailure(operation, transaction.error || new DOMException('Index transaction aborted', 'AbortError')))
      try { apply(transaction) }
      catch (error) { transaction.abort(); reject(new SemanticStorageFailure(operation, error)) }
    }))
  }
  async write(records: SemanticRecord[], removed: string[] = [], lastUpdatedAt?: number): Promise<void> {
    if (!records.length && !removed.length) return
    return this.mutate('write', transaction => {
      const store = transaction.objectStore('documents')
      removed.forEach(key => store.delete(key))
      records.forEach(record => store.put(record))
      if (lastUpdatedAt !== undefined) transaction.objectStore(METADATA_STORE).put(lastUpdatedAt, LAST_UPDATED_AT)
    })
  }
  async clear(): Promise<void> { return this.mutate('clear', transaction => { transaction.objectStore('documents').clear() }) }

  async readPageContents(): Promise<IndexedPageContent[]> {
    return this.access('read', database => new Promise((resolve, reject) => {
      const request = database.transaction(PAGE_CONTENT_STORE).objectStore(PAGE_CONTENT_STORE).getAll()
      request.onsuccess = () => resolve((request.result as IndexedPageContent[]).filter(record =>
        record && typeof record.key === 'string' && typeof record.document === 'string' &&
        record.identifiers && Array.isArray(record.sources) && record.sources.every(source => source && typeof source.id === 'string' && typeof source.origin === 'string')))
      request.onerror = () => reject(new SemanticStorageFailure('read', request.error))
    }))
  }

  async writePageContents(records: IndexedPageContent[], removed: string[] = []): Promise<void> {
    if (!records.length && !removed.length) return
    return this.mutate('write', transaction => {
      const store = transaction.objectStore(PAGE_CONTENT_STORE)
      removed.forEach(key => store.delete(key))
      records.forEach(record => store.put(record))
    }, [PAGE_CONTENT_STORE])
  }

  async prunePageContents(grants: PageIndexGrant[]): Promise<void> {
    return this.mutate('write', transaction => {
      const store = transaction.objectStore(PAGE_CONTENT_STORE)
      const request = store.getAll()
      request.onsuccess = () => {
        for (const record of request.result as IndexedPageContent[]) {
          if (record?.key && (!Array.isArray(record.sources) || !pageContentAllowed(record, grants))) store.delete(record.key)
        }
      }
    }, [PAGE_CONTENT_STORE])
  }
}
