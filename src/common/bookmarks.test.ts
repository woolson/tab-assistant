import assert from 'node:assert/strict'
import test from 'node:test'
import {
  collectBookmarkFolderKeys,
  collectBookmarkFolderUrlSets,
  countBookmarkViewTree,
  extractBookmarkFolderTree,
  extractBookmarkViewTree,
  filterBookmarkFolderTree,
  filterBookmarkViewTree,
  findBookmarkNodeById,
  indexBookmarkFolders,
  isOpenableBookmarkUrl,
  matchesBookmarkUrlSet,
  normalizePinnedBookmarkIds,
  resolveOpenableBookmarkUrl,
  resolvePinnedBookmarkNodes,
  togglePinnedBookmarkId,
} from './bookmarks.ts'

const sampleTree: chrome.bookmarks.BookmarkTreeNode[] = [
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
            id: 'f-work',
            parentId: '1',
            title: '工作台',
            children: [
              { id: 'b-mail', parentId: 'f-work', title: '邮箱', url: 'https://mail.example.com/inbox' },
              { id: 'b-spa-a', parentId: 'f-work', title: '项目A', url: 'https://app.example.com/#/project-a' },
              { id: 'b-js', parentId: 'f-work', title: '脚本', url: 'javascript:void(0)' },
              {
                id: 'f-sub',
                parentId: 'f-work',
                title: '技术文档',
                children: [
                  { id: 'b-docs', parentId: 'f-sub', title: 'React Docs', url: 'https://react.dev/learn/' },
                ],
              },
            ],
          },
          { id: 'b-root', parentId: '1', title: '首页', url: 'https://home.example.com/' },
        ],
      },
      {
        id: '2',
        parentId: '0',
        title: '其他书签',
        children: [
          {
            id: 'f-empty',
            parentId: '2',
            title: '待整理',
            children: [],
          },
        ],
      },
      {
        id: '3',
        parentId: '0',
        title: '移动设备书签',
        children: [],
      },
    ],
  },
]

test('extractBookmarkFolderTree unwraps root and keeps only folder nodes with counts and paths', () => {
  const folders = extractBookmarkFolderTree(sampleTree)
  assert.deepEqual(folders.map(f => f.title), ['书签栏', '其他书签'])
  const bar = folders[0]
  assert.equal(bar.directBookmarkCount, 1)
  assert.equal(bar.totalBookmarkCount, 4)
  assert.equal(bar.children.length, 1)

  const work = bar.children[0]
  assert.equal(work.id, 'f-work')
  assert.equal(work.title, '工作台')
  assert.equal(work.path, '书签栏 / 工作台')
  // javascript: bookmarklet is excluded from openable bookmark count
  assert.equal(work.directBookmarkCount, 2)
  assert.equal(work.totalBookmarkCount, 3)
  assert.equal(work.children.length, 1)
  assert.equal(work.children[0].title, '技术文档')
  assert.equal(work.children[0].path, '书签栏 / 工作台 / 技术文档')
  assert.equal(work.children[0].children.length, 0)

  // Empty user subfolder inside Other Bookmarks is still selectable as a folder node
  assert.equal(folders[1].children.length, 1)
  assert.equal(folders[1].children[0].title, '待整理')

  const indexed = indexBookmarkFolders(folders)
  assert.equal(indexed.get('f-sub')?.path, '书签栏 / 工作台 / 技术文档')
  assert.equal(indexed.has('b-mail'), false)
})

test('filterBookmarkFolderTree filters folders by keyword while retaining matching hierarchy', () => {
  const folders = extractBookmarkFolderTree(sampleTree)
  const filtered = filterBookmarkFolderTree(folders, '技术')
  assert.equal(filtered.length, 1)
  assert.equal(filtered[0].title, '书签栏')
  assert.equal(filtered[0].children[0].title, '工作台')
  assert.equal(filtered[0].children[0].children[0].title, '技术文档')
})

test('collectBookmarkFolderUrlSets includes descendant subfolder URLs and handles hashes accurately', () => {
  const urlSets = collectBookmarkFolderUrlSets(sampleTree)
  const workSet = urlSets.get('f-work')
  assert.ok(workSet)

  // Direct bookmark without hash matches exact URL and anchor-appended URL
  assert.equal(matchesBookmarkUrlSet(workSet, new URL('https://mail.example.com/inbox')), true)
  assert.equal(matchesBookmarkUrlSet(workSet, new URL('https://mail.example.com/inbox#unread')), true)
  assert.equal(matchesBookmarkUrlSet(workSet, new URL('https://mail.example.com/sent')), false)

  // Nested subfolder bookmark is dynamically included in parent folder rule
  assert.equal(matchesBookmarkUrlSet(workSet, new URL('https://react.dev/learn')), true)
  assert.equal(matchesBookmarkUrlSet(workSet, new URL('https://react.dev/learn/')), true)
  assert.equal(matchesBookmarkUrlSet(workSet, new URL('https://react.dev/learn#hooks')), true)

  // SPA hash bookmark only matches its specific hash route
  assert.equal(matchesBookmarkUrlSet(workSet, new URL('https://app.example.com/#/project-a')), true)
  assert.equal(matchesBookmarkUrlSet(workSet, new URL('https://app.example.com/#/project-b')), false)
})

test('extractBookmarkViewTree and filterBookmarkViewTree preserve folders and openable bookmarks', () => {
  const view = extractBookmarkViewTree(sampleTree)
  const counts = countBookmarkViewTree(view)
  assert.deepEqual(counts, { folders: 5, bookmarks: 4 })
  assert.deepEqual(collectBookmarkFolderKeys(view), ['1', 'f-work', 'f-sub', '2', 'f-empty'])

  const filtered = filterBookmarkViewTree(view, 'react.dev')
  assert.equal(filtered.length, 1)
  assert.equal(filtered[0].id, '1')
  assert.equal(filtered[0].children?.[0].id, 'f-work')
  assert.equal(filtered[0].children?.[0].children?.[0].id, 'f-sub')
  assert.equal(filtered[0].children?.[0].children?.[0].children?.[0].id, 'b-docs')

  assert.equal(findBookmarkNodeById(sampleTree, 'f-sub')?.title, '技术文档')
  assert.equal(isOpenableBookmarkUrl('https://react.dev/'), true)
  assert.equal(isOpenableBookmarkUrl('javascript:alert(1)'), false)
})

test('bookmark matching ignores http vs https differences and accepts scheme-less bookmark URLs', () => {
  const treeWithHttpAndSchemeless: chrome.bookmarks.BookmarkTreeNode[] = [{
    id: '0',
    title: '',
    children: [{
      id: 'f-mixed',
      title: '混合协议',
      children: [
        { id: 'b-http', title: 'HTTP 站点', url: 'http://legacy.example.com/portal' },
        { id: 'b-https', title: 'HTTPS 站点', url: 'https://secure.example.com/console' },
        { id: 'b-schemeless', title: '无前缀站点', url: 'internal.example.com/workbench' },
        { id: 'b-protocol-rel', title: '协议相对', url: '//cdn.example.com/assets/guide' },
        { id: 'b-http-spa', title: 'HTTP SPA', url: 'http://spa.example.com/#/dashboard' },
      ],
    }],
  }]

  const urlSets = collectBookmarkFolderUrlSets(treeWithHttpAndSchemeless)
  const mixedSet = urlSets.get('f-mixed')
  assert.ok(mixedSet)

  // http:// bookmark matches https:// tab (and with hash anchor)
  assert.equal(matchesBookmarkUrlSet(mixedSet, new URL('https://legacy.example.com/portal')), true)
  assert.equal(matchesBookmarkUrlSet(mixedSet, new URL('https://legacy.example.com/portal#top')), true)

  // https:// bookmark matches http:// tab
  assert.equal(matchesBookmarkUrlSet(mixedSet, new URL('http://secure.example.com/console')), true)

  // Scheme-less bookmark (no https:// prefix) matches both https:// and http:// tabs
  assert.equal(matchesBookmarkUrlSet(mixedSet, new URL('https://internal.example.com/workbench')), true)
  assert.equal(matchesBookmarkUrlSet(mixedSet, new URL('http://internal.example.com/workbench')), true)
  assert.equal(matchesBookmarkUrlSet(mixedSet, new URL('https://cdn.example.com/assets/guide')), true)

  // SPA hash bookmark ignores http vs https while keeping hash route specificity
  assert.equal(matchesBookmarkUrlSet(mixedSet, new URL('https://spa.example.com/#/dashboard')), true)
  assert.equal(matchesBookmarkUrlSet(mixedSet, new URL('https://spa.example.com/#/settings')), false)

  assert.equal(resolveOpenableBookmarkUrl('internal.example.com/workbench'), 'https://internal.example.com/workbench')
  assert.equal(resolveOpenableBookmarkUrl('not a valid url'), undefined)
})

test('pinned bookmark helpers normalize stored IDs, toggle folders or bookmarks, and resolve nodes in pin order', () => {
  assert.deepEqual(normalizePinnedBookmarkIds([' f-work ', '', 'b-docs', 'f-work', null, 12]), ['f-work', 'b-docs'])
  assert.deepEqual(normalizePinnedBookmarkIds(null), [])

  const pinned1 = togglePinnedBookmarkId([], 'f-work')
  const pinned2 = togglePinnedBookmarkId(pinned1, 'b-docs')
  assert.deepEqual(pinned2, ['f-work', 'b-docs'])
  assert.deepEqual(togglePinnedBookmarkId(pinned2, 'f-work'), ['b-docs'])

  const view = extractBookmarkViewTree(sampleTree)
  const resolved = resolvePinnedBookmarkNodes(view, ['b-docs', 'missing-id', 'f-work'])
  assert.deepEqual(resolved.map(node => ({ id: node.id, kind: node.kind, direct: node.directBookmarkCount })), [
    { id: 'b-docs', kind: 'bookmark', direct: 0 },
    { id: 'f-work', kind: 'folder', direct: 2 },
  ])
})
