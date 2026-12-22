import { Marked } from 'marked'

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }

function escapeHtml(value) {
  return String(value ?? '').replaceAll(/[&<>"']/g, (char) => ESCAPES[char])
}

const EXECUTABLE_FREE = new Set(['http', 'https', 'mailto', 'tel'])

function safeUrl(href) {
  const raw = String(href ?? '').trim()
  // Browsers drop tabs, newlines and leading control characters before reading the scheme:
  // `java\tscript:alert(1)` executes.
  const probe = [...raw].filter((char) => char > ' ').join('')
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(probe.split(/[/?#]/)[0])
  if (!scheme) return raw
  return EXECUTABLE_FREE.has(scheme[1].toLowerCase()) ? raw : ''
}

const snapshotMarked = new Marked({ async: false, gfm: true })

snapshotMarked.use({
  renderer: {
    html({ text, block }) {
      const escaped = escapeHtml(String(text).trim())
      return block ? `<p>${escaped}</p>\n` : escaped
    },
    link({ href, title, tokens }) {
      const text = this.parser.parseInline(tokens)
      const url = safeUrl(href)
      if (!url) return text
      const label = title ? ` title="${escapeHtml(title)}"` : ''
      return `<a href="${escapeHtml(url)}"${label}>${text}</a>`
    },
    image({ href, title, text }) {
      const url = safeUrl(href)
      if (!url) return escapeHtml(text)
      const label = title ? ` title="${escapeHtml(title)}"` : ''
      return `<img src="${escapeHtml(url)}" alt="${escapeHtml(text)}"${label}>`
    },
  },
})

const STYLE = `:root{color-scheme:light dark}
body{margin:0;padding:2rem 1rem;font:16px/1.6 system-ui,sans-serif}
main{max-width:48rem;margin:0 auto}
.snapshot-open{margin:0 0 2rem;font-weight:600}
pre{overflow-x:auto;padding:.75rem;border-radius:.5rem;background:rgba(127,127,127,.15)}
code{font-size:.9em}
table{border-collapse:collapse}
th,td{border:1px solid rgba(127,127,127,.4);padding:.25rem .5rem;text-align:left}`

// A description containing `</script>` would otherwise close this element.
function jsonLdBlock(data) {
  if (!data) return []
  const json = JSON.stringify(data).replaceAll('<', '\\u003c')
  return [`<script type="application/ld+json">${json}</script>`]
}

// Keys are spelled here, not in the bake script: the i18n test only scans `src/`.
export const SNAPSHOT_LABEL_KEYS = { openApp: 'snapshot.openApp' }
const DEFAULT_LABELS = { openApp: 'Open in the interactive documentation' }

export function toSnapshotHtml({
  markdown = '',
  title = '',
  description = '',
  jsonLd = null,
  canonical = '',
  appUrl = '',
  markdownUrl = '',
  llmsUrl = '',
  lang = 'en',
  labels = {},
} = {}) {
  const { openApp } = { ...DEFAULT_LABELS, ...labels }
  const head = [
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escapeHtml(title)}</title>`,
    description ? `<meta name="description" content="${escapeHtml(description)}">` : '',
    canonical ? `<link rel="canonical" href="${escapeHtml(canonical)}">` : '',
    markdownUrl
      ? `<link rel="alternate" type="text/markdown" href="${escapeHtml(markdownUrl)}">`
      : '',
    llmsUrl ? `<link rel="describedby" href="${escapeHtml(llmsUrl)}">` : '',
    ...jsonLdBlock(jsonLd),
    `<style>${STYLE}</style>`,
  ].filter(Boolean)

  const body = [
    '<main>',
    appUrl
      ? `<p class="snapshot-open"><a href="${escapeHtml(appUrl)}">${escapeHtml(openApp)}</a></p>`
      : '',
    '<article>',
    snapshotMarked.parse(markdown).trim(),
    '</article>',
    '</main>',
  ].filter(Boolean)

  const html = [
    '<!doctype html>',
    `<html lang="${escapeHtml(lang)}">`,
    '<head>',
    ...head,
    '</head>',
    '<body>',
    ...body,
    '</body>',
    '</html>',
  ]
  return `${html.join('\n')}\n`
}
