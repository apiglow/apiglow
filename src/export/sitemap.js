import { bakedUrl } from './site-layout.js'

const XML_ESCAPE = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }

function escapeXml(value) {
  return String(value ?? '').replaceAll(/[&<>"']/g, (char) => XML_ESCAPE[char])
}

function specTargets({ specId = '', model, pages = [], scenarios = [] }) {
  return [
    { kind: 'overview', specId },
    ...pages.map((page) => ({ kind: 'page', id: page.slug, specId })),
    ...scenarios.map((entry) => ({ kind: 'scenario', id: entry.id, specId })),
    ...(model?.operations ?? []).map((op) => ({ kind: 'op', id: op.id, specId })),
    ...(model?.webhooks ?? []).map((webhook) => ({ kind: 'op', id: webhook.id, specId })),
  ]
}

export function toSitemap(sources, { siteUrl = '' } = {}) {
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
  ]
  for (const source of sources ?? []) {
    for (const target of specTargets(source)) {
      lines.push(`  <url><loc>${escapeXml(bakedUrl(siteUrl, target))}</loc></url>`)
    }
  }
  lines.push('</urlset>')
  return `${lines.join('\n')}\n`
}
