import assert from 'node:assert/strict'
import test from 'node:test'
import {
  collectBookmarkFolderKeys,
  collectBookmarkFolderUrlSets,
  containsBookmarkSubtreeId,
  countBookmarkViewTree,
  createFolderInBookmarkTree,
  extractBookmarkFolderTree,
  extractBookmarkViewTree,
  extractWritableBookmarkFolders,
  filterBookmarkFolderTree,
  filterBookmarkViewTree,
  findBookmarkNodeById,
  indexBookmarkFolders,
  indexBookmarkViewNodes,
  isBookmarkNodeModifiable,
  isOpenableBookmarkUrl,
  matchesBookmarkUrlSet,
  moveNodeInBookmarkTree,
  normalizePinnedBookmarkIds,
  planBookmarkTreeMove,
  removeNodeInBookmarkTree,
  reorderPinnedBookmarkIds,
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

test('extractWritableBookmarkFolders includes empty system root folders while excluding unmodifiable folders', () => {
  const treeWithManaged: chrome.bookmarks.BookmarkTreeNode[] = [
    ...sampleTree.map(root => ({
      ...root,
      children: [
        ...(root.children || []),
        {
          id: '4',
          parentId: '0',
          title: '企业托管书签',
          unmodifiable: 'managed' as const,
          children: [{ id: 'm-1', parentId: '4', title: '内网', url: 'https://intra.example.com' }],
        },
      ],
    })),
  ]

  const writable = extractWritableBookmarkFolders(treeWithManaged)
  assert.deepEqual(writable.map(folder => folder.title), ['书签栏', '其他书签', '移动设备书签'])
})

test('planBookmarkTreeMove validates root protection, cycle prevention, Chromium raw indices, and no-op moves', () => {
  const view = extractBookmarkViewTree(sampleTree)
  const indexed = indexBookmarkViewNodes(view)

  assert.equal(isBookmarkNodeModifiable(indexed.get('1')!), false)
  assert.equal(isBookmarkNodeModifiable(indexed.get('f-work')!), true)
  assert.equal(isBookmarkNodeModifiable(indexed.get('b-mail')!), true)
  assert.equal(containsBookmarkSubtreeId(indexed.get('f-work')!, 'b-docs'), true)
  assert.equal(containsBookmarkSubtreeId(indexed.get('f-work')!, 'b-root'), false)

  // Root system folder cannot be moved or have siblings inserted before/after it
  assert.equal(planBookmarkTreeMove(view, '1', '2', 'after'), undefined)
  assert.equal(planBookmarkTreeMove(view, 'b-mail', '1', 'before'), undefined)
  // Dropping inside a root system folder is allowed
  assert.deepEqual(planBookmarkTreeMove(view, 'b-mail', '2', 'inside'), { parentId: '2' })

  // Folder cannot be moved into itself or any descendant
  assert.equal(planBookmarkTreeMove(view, 'f-work', 'f-work', 'inside'), undefined)
  assert.equal(planBookmarkTreeMove(view, 'f-work', 'f-sub', 'inside'), undefined)
  assert.equal(planBookmarkTreeMove(view, 'f-work', 'b-docs', 'before'), undefined)

  // Moving within same parent preserves raw Chromium child index (note b-js is at raw index 2, f-sub is at raw index 3)
  assert.deepEqual(planBookmarkTreeMove(view, 'b-mail', 'f-sub', 'after'), {
    parentId: 'f-work',
    index: 4,
  })
  assert.deepEqual(planBookmarkTreeMove(view, 'f-sub', 'b-mail', 'before'), {
    parentId: 'f-work',
    index: 0,
  })

  // Dropping adjacent to own current slot is detected as no-op
  assert.equal(planBookmarkTreeMove(view, 'b-mail', 'b-spa-a', 'before'), undefined)
  assert.equal(planBookmarkTreeMove(view, 'b-spa-a', 'b-mail', 'after'), undefined)
})

test('reorderPinnedBookmarkIds and demo tree create/move/remove mutations preserve Chromium move semantics', () => {
  assert.deepEqual(
    reorderPinnedBookmarkIds(['f-work', 'b-docs', 'b-root'], 'f-work', 'b-docs', 'after'),
    ['b-docs', 'f-work', 'b-root'],
  )
  assert.deepEqual(
    reorderPinnedBookmarkIds(['f-work', 'b-docs', 'b-root'], 'b-root', 'f-work', 'before'),
    ['b-root', 'f-work', 'b-docs'],
  )

  // Create folder inside initially empty root folder '3'
  let nextTree = createFolderInBookmarkTree(sampleTree, '3', '移动端收藏', 'f-mobile-new')
  let view = extractBookmarkViewTree(nextTree)
  assert.ok(indexBookmarkViewNodes(view).get('f-mobile-new'))

  // Move b-mail (index 0 in f-work) after f-sub (index 3 in f-work) -> Chromium move index 4
  const moveDownPlan = planBookmarkTreeMove(view, 'b-mail', 'f-sub', 'after')
  assert.deepEqual(moveDownPlan, { parentId: 'f-work', index: 4 })
  nextTree = moveNodeInBookmarkTree(nextTree, 'b-mail', moveDownPlan!)
  view = extractBookmarkViewTree(nextTree)
  const workChildrenAfterMove = indexBookmarkViewNodes(view).get('f-work')?.children?.map(c => c.id)
  assert.deepEqual(workChildrenAfterMove, ['b-spa-a', 'f-sub', 'b-mail'])

  // Remove folder f-sub (deletes f-sub and its nested b-docs)
  nextTree = removeNodeInBookmarkTree(nextTree, 'f-sub')
  view = extractBookmarkViewTree(nextTree)
  assert.equal(indexBookmarkViewNodes(view).has('f-sub'), false)
  assert.equal(indexBookmarkViewNodes(view).has('b-docs'), false)
})

test('Edge workspace container root and direct workspace folders are protected while subfolders inside workspaces stay modifiable', () => {
  const edgeTree = [
    {
      id: '0',
      title: '',
      children: [
        {
          id: '1',
          parentId: '0',
          title: '收藏夹栏',
          folderType: 'bookmarks-bar',
          children: [
            { id: 'b-1', parentId: '1', title: '普通书签', url: 'https://example.com' },
          ],
        },
        {
          id: '488',
          parentId: '0',
          title: '工作区',
          children: [
            {
              id: '496',
              parentId: '488',
              title: '工作区1',
              children: [
                {
                  id: 'f-ws-sub',
                  parentId: '496',
                  title: '工作区子目录',
                  children: [],
                },
              ],
            },
          ],
        },
      ],
    },
  ] as unknown as chrome.bookmarks.BookmarkTreeNode[]

  const view = extractBookmarkViewTree(edgeTree)
  const indexed = indexBookmarkViewNodes(view)

  // '488' (工作区) is unmodifiable container root; '496' (工作区1) is root-protected from deletion/move, but accepts children inside
  assert.equal(indexed.get('488')?.unmodifiable, true)
  assert.equal(isBookmarkNodeModifiable(indexed.get('488')!), false)
  assert.equal(indexed.get('496')?.isRootFolder, true)
  assert.equal(indexed.get('496')?.unmodifiable, false)
  assert.equal(isBookmarkNodeModifiable(indexed.get('496')!), false)
  assert.equal(isBookmarkNodeModifiable(indexed.get('f-ws-sub')!), true)

  // Cannot drop directly inside '488' (工作区), CAN drop inside '496' (工作区1)
  assert.equal(planBookmarkTreeMove(view, 'b-1', '488', 'inside'), undefined)
  assert.deepEqual(planBookmarkTreeMove(view, 'b-1', '496', 'inside'), { parentId: '496' })

  const writable = extractWritableBookmarkFolders(edgeTree)
  assert.equal(writable[0].selectable, true)
  assert.equal(writable[1].id, '488')
  assert.equal(writable[1].selectable, false)
  assert.equal(writable[1].children[0].id, '496')
  assert.equal(writable[1].children[0].selectable, true)
})
