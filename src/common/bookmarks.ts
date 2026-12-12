export interface BookmarkUrlMatchSet {
  exactUrls: Set<string>
  pageUrls: Set<string>
}

const SCHEMELESS_HOST_PATTERN = /^(?:localhost|(?:[a-zA-Z0-9-]+\.)+[a-zA-Z0-9-]+|\d{1,3}(?:\.\d{1,3}){3}|\[[0-9a-fA-F:]+\])(?::\d+)?(?:[/?#]|$)/

function stripHttpScheme(href: string, protocol: string): string {
  if (protocol === 'http:' || protocol === 'https:') {
    return href.replace(/^https?:\/\//i, '')
  }
  return href
}

export function normalizeBookmarkExactUrl(address: URL): string {
  return stripHttpScheme(address.href, address.protocol)
}

export function normalizeBookmarkPageUrl(address: URL): string {
  const baseHref = stripHttpScheme(address.href, address.protocol)
  const hashIndex = baseHref.indexOf('#')
  const withoutHash = hashIndex >= 0 ? baseHref.slice(0, hashIndex) : baseHref
  if (!address.search && address.pathname.length > 1 && withoutHash.endsWith('/')) {
    return withoutHash.slice(0, -1)
  }
  return withoutHash
}

export const OPEN_BOOKMARK_FOLDER = 'ta:open-bookmark-folder'
export const PINNED_BOOKMARKS_STORAGE_KEY = 'TA_PINNED_BOOKMARK_IDS'

export function normalizePinnedBookmarkIds(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  const result: string[] = []
  for (const item of value) {
    if (typeof item !== 'string') continue
    const id = item.trim()
    if (!id || seen.has(id)) continue
    seen.add(id)
    result.push(id)
  }
  return result
}

export function togglePinnedBookmarkId(currentIds: readonly string[], targetId: string): string[] {
  const id = targetId.trim()
  if (!id) return [...currentIds]
  if (currentIds.includes(id)) {
    return currentIds.filter(item => item !== id)
  }
  return [...currentIds, id]
}

export function indexBookmarkViewNodes(nodes: BookmarkViewNode[]): Map<string, BookmarkViewNode> {
  const map = new Map<string, BookmarkViewNode>()
  const visit = (list: BookmarkViewNode[]) => {
    for (const node of list) {
      map.set(node.id, node)
      if (node.children?.length) visit(node.children)
    }
  }
  visit(nodes)
  return map
}

export function resolvePinnedBookmarkNodes(
  tree: BookmarkViewNode[],
  pinnedIds: readonly string[],
): BookmarkViewNode[] {
  if (!pinnedIds.length || !tree.length) return []
  const nodeMap = indexBookmarkViewNodes(tree)
  return pinnedIds
    .map(id => nodeMap.get(id))
    .filter((node): node is BookmarkViewNode => Boolean(node))
}

export interface OpenBookmarkFolderRequest {
  type: typeof OPEN_BOOKMARK_FOLDER
  folderId: string
  windowId: number
}

export type OpenBookmarkFolderResult =
  | { ok: true; count: number; skipped?: number }
  | { ok: false; error?: 'empty' | 'missing' }

export interface BookmarkFolderNode {
  id: string
  title: string
  path: string
  directBookmarkCount: number
  totalBookmarkCount: number
  children: BookmarkFolderNode[]
}

export interface BookmarkViewNode {
  id: string
  kind: 'folder' | 'bookmark'
  title: string
  url?: string
  directBookmarkCount: number
  totalBookmarkCount: number
  children?: BookmarkViewNode[]
}

const ALLOWED_BROWSER_HOSTS = new Set([
  'settings',
  'bookmarks',
  'favorites',
  'history',
  'downloads',
  'extensions',
  'newtab',
  'new-tab-page',
  'help',
  'flags',
  'version',
  'apps',
  'inspect',
])

export function resolveOpenableBookmarkUrl(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  if (!trimmed || /\s/.test(trimmed)) return undefined
  try {
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
      const address = new URL(trimmed)
      if (['http:', 'https:'].includes(address.protocol)) return address.hostname ? address.href : undefined
      if (address.protocol === 'file:') return address.href
      if (address.protocol === 'about:') return address.pathname === 'blank' ? address.href : undefined
      if (['chrome:', 'edge:'].includes(address.protocol) && ALLOWED_BROWSER_HOSTS.has(address.hostname)) {
        return address.href
      }
      return undefined
    }
    if (trimmed.startsWith('//')) {
      const address = new URL(`https:${trimmed}`)
      return address.hostname ? address.href : undefined
    }
    if (SCHEMELESS_HOST_PATTERN.test(trimmed)) {
      const address = new URL(`https://${trimmed}`)
      return address.hostname ? address.href : undefined
    }
    return undefined
  } catch {
    return undefined
  }
}

export function isOpenableBookmarkUrl(value: unknown): value is string {
  return resolveOpenableBookmarkUrl(value) !== undefined
}

export function addBookmarkUrlToMatchSet(target: BookmarkUrlMatchSet, rawUrl: string): boolean {
  const resolved = resolveOpenableBookmarkUrl(rawUrl)
  if (!resolved) return false
  try {
    const address = new URL(resolved)
    target.exactUrls.add(normalizeBookmarkExactUrl(address))
    if (!address.hash) {
      target.pageUrls.add(normalizeBookmarkPageUrl(address))
    }
    return true
  } catch {
    return false
  }
}

export function matchesBookmarkUrlSet(set: BookmarkUrlMatchSet | undefined, address: URL): boolean {
  if (!set) return false
  if (set.exactUrls.has(normalizeBookmarkExactUrl(address))) return true
  return set.pageUrls.has(normalizeBookmarkPageUrl(address))
}

export function isBookmarkFolderNode(node: Pick<chrome.bookmarks.BookmarkTreeNode, 'url' | 'children'>): boolean {
  return !node.url
}

export function findBookmarkNodeById(
  nodes: chrome.bookmarks.BookmarkTreeNode[],
  targetId: string,
): chrome.bookmarks.BookmarkTreeNode | undefined {
  for (const node of nodes) {
    if (node.id === targetId) return node
    if (node.children?.length) {
      const found = findBookmarkNodeById(node.children, targetId)
      if (found) return found
    }
  }
  return undefined
}

function unwrapRootBookmarkNodes(nodes: chrome.bookmarks.BookmarkTreeNode[]): chrome.bookmarks.BookmarkTreeNode[] {
  const unwrapped: chrome.bookmarks.BookmarkTreeNode[] = []
  for (const node of nodes) {
    if (!node.url && !node.title?.trim() && Array.isArray(node.children)) {
      unwrapped.push(...node.children)
    } else {
      unwrapped.push(node)
    }
  }
  return unwrapped
}

/**
 * 为每个收藏夹文件夹收集其自身及所有嵌套子文件夹内的书签 URL 集合（动态绑定匹配用）。
 */
export function collectBookmarkFolderUrlSets(
  nodes: chrome.bookmarks.BookmarkTreeNode[],
): Map<string, BookmarkUrlMatchSet> {
  const result = new Map<string, BookmarkUrlMatchSet>()

  const visit = (node: chrome.bookmarks.BookmarkTreeNode): BookmarkUrlMatchSet | undefined => {
    if (node.url) return undefined
    const exactUrls = new Set<string>()
    const pageUrls = new Set<string>()
    const current: BookmarkUrlMatchSet = { exactUrls, pageUrls }

    for (const child of node.children || []) {
      if (child.url) {
        if (isOpenableBookmarkUrl(child.url)) {
          addBookmarkUrlToMatchSet(current, child.url)
        }
      } else {
        const childSet = visit(child)
        if (childSet) {
          childSet.exactUrls.forEach(url => exactUrls.add(url))
          childSet.pageUrls.forEach(url => pageUrls.add(url))
        }
      }
    }

    if (node.id) {
      result.set(node.id, current)
    }
    return current
  }

  for (const node of nodes) {
    visit(node)
  }
  return result
}

/**
 * 提取纯文件夹树（不展示任何书签叶子节点），用于分组规则的收藏夹导入与编辑选择。
 */
export function extractBookmarkFolderTree(
  nodes: chrome.bookmarks.BookmarkTreeNode[],
  untitledLabel = '未命名文件夹',
): BookmarkFolderNode[] {
  const roots = unwrapRootBookmarkNodes(nodes)

  const buildFolder = (
    node: chrome.bookmarks.BookmarkTreeNode,
    ancestors: string[],
  ): BookmarkFolderNode | undefined => {
    if (!isBookmarkFolderNode(node)) return undefined
    const title = node.title?.trim() || untitledLabel
    const nextAncestors = [...ancestors, title]
    const children: BookmarkFolderNode[] = []
    let directBookmarkCount = 0
    let nestedBookmarkCount = 0

    for (const child of node.children || []) {
      if (child.url) {
        if (isOpenableBookmarkUrl(child.url)) directBookmarkCount += 1
      } else {
        const childFolder = buildFolder(child, nextAncestors)
        if (childFolder) {
          children.push(childFolder)
          nestedBookmarkCount += childFolder.totalBookmarkCount
        }
      }
    }

    return {
      id: node.id,
      title,
      path: nextAncestors.join(' / '),
      directBookmarkCount,
      totalBookmarkCount: directBookmarkCount + nestedBookmarkCount,
      children,
    }
  }

  const topFolders = roots
    .map(node => buildFolder(node, []))
    .filter((node): node is BookmarkFolderNode => Boolean(node))

  const nonEmptyTopFolders = topFolders.filter(
    folder => folder.children.length > 0 || folder.totalBookmarkCount > 0,
  )
  return nonEmptyTopFolders.length > 0 ? nonEmptyTopFolders : topFolders
}

export function filterBookmarkFolderTree(
  nodes: BookmarkFolderNode[],
  rawQuery: string,
): BookmarkFolderNode[] {
  const query = rawQuery.trim().toLowerCase()
  if (!query) return nodes

  const filterNode = (node: BookmarkFolderNode): BookmarkFolderNode | undefined => {
    const filteredChildren = node.children
      .map(filterNode)
      .filter((child): child is BookmarkFolderNode => Boolean(child))

    if (node.title.toLowerCase().includes(query) || filteredChildren.length > 0) {
      return {
        ...node,
        children: filteredChildren.length > 0 ? filteredChildren : node.children,
      }
    }
    return undefined
  }

  return nodes
    .map(filterNode)
    .filter((node): node is BookmarkFolderNode => Boolean(node))
}

export function indexBookmarkFolders(
  nodes: BookmarkFolderNode[],
): Map<string, BookmarkFolderNode> {
  const map = new Map<string, BookmarkFolderNode>()
  const visit = (list: BookmarkFolderNode[]) => {
    for (const item of list) {
      map.set(item.id, item)
      if (item.children.length) visit(item.children)
    }
  }
  visit(nodes)
  return map
}

/**
 * 提取完整的收藏夹视图树（包含文件夹与书签项），用于主导航「收藏夹」Tab 展示。
 */
export function extractBookmarkViewTree(
  nodes: chrome.bookmarks.BookmarkTreeNode[],
  untitledFolderLabel = '未命名文件夹',
): BookmarkViewNode[] {
  const roots = unwrapRootBookmarkNodes(nodes)

  const buildNode = (node: chrome.bookmarks.BookmarkTreeNode): BookmarkViewNode | undefined => {
    if (node.url) {
      const resolvedUrl = resolveOpenableBookmarkUrl(node.url)
      if (!resolvedUrl) return undefined
      return {
        id: node.id,
        kind: 'bookmark',
        title: node.title?.trim() || node.url,
        url: resolvedUrl,
        directBookmarkCount: 0,
        totalBookmarkCount: 0,
      }
    }

    const title = node.title?.trim() || untitledFolderLabel
    const children: BookmarkViewNode[] = []
    let directBookmarkCount = 0
    let totalBookmarkCount = 0

    for (const child of node.children || []) {
      const built = buildNode(child)
      if (!built) continue
      children.push(built)
      if (built.kind === 'bookmark') {
        directBookmarkCount += 1
        totalBookmarkCount += 1
      } else {
        totalBookmarkCount += built.totalBookmarkCount
      }
    }

    return {
      id: node.id,
      kind: 'folder',
      title,
      directBookmarkCount,
      totalBookmarkCount,
      children,
    }
  }

  const topNodes = roots
    .map(buildNode)
    .filter((node): node is BookmarkViewNode => Boolean(node))

  const nonEmptyTopNodes = topNodes.filter(
    node => node.kind === 'bookmark' || (node.children?.length ?? 0) > 0,
  )
  return nonEmptyTopNodes.length > 0 ? nonEmptyTopNodes : topNodes
}

export function filterBookmarkViewTree(
  nodes: BookmarkViewNode[],
  rawQuery: string,
): BookmarkViewNode[] {
  const query = rawQuery.trim().toLowerCase()
  if (!query) return nodes

  const filterNode = (node: BookmarkViewNode): BookmarkViewNode | undefined => {
    if (node.kind === 'bookmark') {
      const matchesTitle = node.title.toLowerCase().includes(query)
      const matchesUrl = Boolean(node.url?.toLowerCase().includes(query))
      return matchesTitle || matchesUrl ? node : undefined
    }

    if (node.title.toLowerCase().includes(query)) {
      return node
    }

    const children = (node.children || [])
      .map(filterNode)
      .filter((child): child is BookmarkViewNode => Boolean(child))

    if (!children.length) return undefined
    return {
      ...node,
      children,
    }
  }

  return nodes
    .map(filterNode)
    .filter((node): node is BookmarkViewNode => Boolean(node))
}

export function countBookmarkViewTree(nodes: BookmarkViewNode[]): { folders: number; bookmarks: number } {
  let folders = 0
  let bookmarks = 0

  const visit = (list: BookmarkViewNode[]) => {
    for (const node of list) {
      if (node.kind === 'folder') {
        folders += 1
        if (node.children?.length) visit(node.children)
      } else {
        bookmarks += 1
      }
    }
  }

  visit(nodes)
  return { folders, bookmarks }
}

export function collectBookmarkFolderKeys(nodes: BookmarkViewNode[]): string[] {
  const keys: string[] = []
  const visit = (list: BookmarkViewNode[]) => {
    for (const node of list) {
      if (node.kind === 'folder') {
        keys.push(node.id)
        if (node.children?.length) visit(node.children)
      }
    }
  }
  visit(nodes)
  return keys
}

export function requestOpenBookmarkFolder(
  request: OpenBookmarkFolderRequest,
): Promise<OpenBookmarkFolderResult> {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(request, (response: OpenBookmarkFolderResult | undefined) => {
      if (chrome.runtime.lastError || !response) {
        reject(new Error('Open bookmark folder request failed'))
        return
      }
      resolve(response)
    })
  })
}

export function createDemoBookmarkTree(): chrome.bookmarks.BookmarkTreeNode[] {
  return [
    {
      id: '0',
      title: '',
      children: [
        {
          id: '1',
          parentId: '0',
          title: '书签栏',
          children: [
            {
              id: 'demo-folder-ai',
              parentId: '1',
              title: 'AI 工具箱',
              children: [
                {
                  id: 'demo-bm-chatgpt',
                  parentId: 'demo-folder-ai',
                  title: 'ChatGPT',
                  url: 'https://chatgpt.com/',
                },
                {
                  id: 'demo-bm-claude',
                  parentId: 'demo-folder-ai',
                  title: 'Claude',
                  url: 'https://claude.ai/',
                },
                {
                  id: 'demo-folder-ai-docs',
                  parentId: 'demo-folder-ai',
                  title: '模型文档',
                  children: [
                    {
                      id: 'demo-bm-openai-docs',
                      parentId: 'demo-folder-ai-docs',
                      title: 'OpenAI Platform',
                      url: 'https://platform.openai.com/docs',
                    },
                  ],
                },
              ],
            },
            {
              id: 'demo-folder-fe',
              parentId: '1',
              title: '前端研发',
              children: [
                {
                  id: 'demo-bm-github',
                  parentId: 'demo-folder-fe',
                  title: 'GitHub',
                  url: 'https://github.com/',
                },
                {
                  id: 'demo-bm-antd',
                  parentId: 'demo-folder-fe',
                  title: 'Ant Design',
                  url: 'https://ant.design/',
                },
                {
                  id: 'demo-bm-mdn',
                  parentId: 'demo-folder-fe',
                  title: 'MDN Web Docs',
                  url: 'https://developer.mozilla.org/',
                },
              ],
            },
          ],
        },
        {
          id: '2',
          parentId: '0',
          title: '其他书签',
          children: [
            {
              id: 'demo-folder-reading',
              parentId: '2',
              title: '阅读清单',
              children: [
                {
                  id: 'demo-bm-chrome-ext',
                  parentId: 'demo-folder-reading',
                  title: 'Chrome Extensions 开发指南',
                  url: 'https://developer.chrome.com/docs/extensions/',
                },
              ],
            },
          ],
        },
      ],
    },
  ]
}
