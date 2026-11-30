import { env, pipeline, type FeatureExtractionPipeline } from '@huggingface/transformers'
import { SemanticIndex } from '../../common/semanticIndex'
import { IndexedSemanticStore } from '../../common/semanticStore'
import { SEMANTIC_MODEL, SEMANTIC_MODEL_CACHE, SEMANTIC_REVISION, SEMANTIC_RUNTIME_VERSION } from '../../common/semanticSearch'
import { readPageIndexConfig } from '../../common/pageIndex'

let engine: SemanticIndex | undefined
let extractor: FeatureExtractionPipeline | undefined
const downloads = new Map<string, { loaded: number; total: number }>()

function createIndex(assetBase: string) {
  env.allowLocalModels = false
  env.allowRemoteModels = true
  env.remoteHost = 'https://huggingface.co/'
  env.useBrowserCache = false
  env.useFSCache = false
  env.useCustomCache = true
  env.customCache = {
    match: async (request: string) => (await caches.open(SEMANTIC_MODEL_CACHE)).match(request),
    put: async (request: string, response: Response) => (await caches.open(SEMANTIC_MODEL_CACHE)).put(request, response),
  }
  env.backends.onnx.wasm!.wasmPaths = `${assetBase}semantic-runtime/`
  env.backends.onnx.wasm!.numThreads = 1
  env.backends.onnx.wasm!.proxy = false
  const store = new IndexedSemanticStore()
  return new SemanticIndex(store, {
    async load(progress) {
      extractor = await pipeline('feature-extraction', SEMANTIC_MODEL, {
        revision: SEMANTIC_REVISION, dtype: 'q8', device: 'wasm',
        progress_callback: event => {
          if ('file' in event && event.file) {
            const previous = downloads.get(event.file) || { loaded: 0, total: 0 }
            const data = event as { loaded?: number; total?: number; status: string }
            const total = data.total || previous.total
            downloads.set(event.file, { loaded: data.status === 'done' ? total : data.loaded ?? previous.loaded, total })
            progress(Array.from(downloads.values()).reduce((sum, value) => sum + value.loaded, 0), Array.from(downloads.values()).reduce((sum, value) => sum + value.total, 0))
          }
        },
      })
    },
    async embed(texts, query) {
      if (!extractor) throw new Error('model')
      const result = await extractor(texts.map(text => `${query ? 'query' : 'passage'}: ${text}`), { pooling: 'mean', normalize: true })
      return result.tolist() as number[][]
    },
  }, status => postMessage({ event: 'status', status }), store)
}

self.onmessage = event => {
  const { id, action, assetBase, snapshot, query, filter, removal, page, pageConfig, targets } = event.data
  void (async () => {
    if (!engine) engine = createIndex(assetBase)
    if (action === 'page-config') await engine.configurePages(readPageIndexConfig(pageConfig), true)
    else if (action === 'capture-page') await engine.capturePage(page, readPageIndexConfig(pageConfig))
    else if (action === 'sync' || action === 'query' || action === 'page-labels') {
      try { await engine.configurePages(readPageIndexConfig(pageConfig)) } catch { /* Metadata and the session index still work. */ }
    }
    if (action === 'sync') await engine.sync(snapshot)
    else if (action === 'remove') await engine.remove(removal)
    else if (action === 'reindex') await engine.reindex()
    else if (action === 'query') return { hits: await engine.query(query, filter), status: engine.status }
    else if (action === 'page-labels') return { pageLabels: await engine.pageLabels(targets) }
    return { status: engine.status }
  })().then(value => postMessage({ id, ok: true, ...value }), () => postMessage({ id, ok: false }))
}

// The host waits for this before sending private search metadata to the worker.
postMessage({ event: 'ready', runtimeVersion: SEMANTIC_RUNTIME_VERSION })
