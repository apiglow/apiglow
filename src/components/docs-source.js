import { dedentDocsContent, docsFormat, docsPageFormat } from '../docs/pages.js'
import { fetchTextCached } from './remote-text.js'

const SCRIPT_TYPE_FORMATS = {
  'text/markdown': 'markdown',
  'text/x-markdown': 'markdown',
  'text/html': 'html',
  'text/plain': 'text',
}

function elementFormat(element) {
  const type = (element.getAttribute('type') ?? '').split(';')[0].trim().toLowerCase()
  return SCRIPT_TYPE_FORMATS[type] ?? null
}

export async function loadDocsPageSource(page) {
  if (page.content) {
    return { text: dedentDocsContent(page.content), format: docsPageFormat(page) }
  }
  if (page.contentId) {
    const element = document.getElementById(page.contentId)
    if (!element) throw new Error(`no element with id "${page.contentId}"`)
    return {
      text: dedentDocsContent(element.textContent),
      format: docsFormat(page.format) ?? elementFormat(element) ?? 'markdown',
    }
  }
  return { text: await fetchTextCached(page.url), format: docsPageFormat(page) }
}

export function docsPageSourceLabel(page) {
  if (page.url) return page.url
  if (page.contentId) return `#${page.contentId}`
  return page.slug
}
