import { pageIndexDocument, pageIndexLabel, pageIndexText, type PageIndexKind, type PageIndexSummary } from '../../common/pageIndex'

export function pageTitleLabel(doc: Document, summary: PageIndexSummary, kind: PageIndexKind, original: string): string {
  const description = pageIndexText(doc.querySelector('meta[name="description"], meta[property="og:description"]')?.getAttribute('content'), 100)
  // A shared site description does not identify the current view.
  let detail = summary.detail || ''
  if (description && ` ${detail}`.endsWith(` ${description}`)) detail = detail.slice(0, -description.length).trimEnd()
  const page = pageIndexDocument({ ...summary, detail }, kind)
  return page ? pageIndexLabel(page.document, original) : ''
}

export function createPageTitleUpdater(doc: Pick<Document, 'title'>) {
  let nativeTitle = doc.title
  let written: string | undefined
  let revision = 0
  let lastView: { url: string; label: string } | undefined

  function original() {
    if (doc.title !== written) {
      if (written !== undefined) revision++
      nativeTitle = doc.title
      written = undefined
    }
    return nativeTitle
  }

  function restore() {
    original()
    if (written !== undefined) doc.title = nativeTitle
    written = undefined
  }

  function update(url: string, expectedTitle: string, label: string, cached = false): boolean {
    const current = original()
    if (current !== expectedTitle) return false
    const site = pageIndexText(current, 48)
    const context = pageIndexText(label, 48)
    if (!context || current.normalize('NFKC').toLowerCase().includes(context.normalize('NFKC').toLowerCase()) ||
      !cached && lastView && lastView.url !== url && lastView.label === context) {
      restore()
      return false
    }
    const next = site ? `${context} · ${site}` : context
    lastView = { url, label: context }
    if (doc.title !== next) {
      written = next
      doc.title = next
    }
    return true
  }

  return { original, update, restore, revision: () => revision }
}
