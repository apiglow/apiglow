import DOMPurify from 'dompurify'
import hljs from 'highlight.js/lib/core'
import bash from 'highlight.js/lib/languages/bash'
import csharp from 'highlight.js/lib/languages/csharp'
import go from 'highlight.js/lib/languages/go'
import http from 'highlight.js/lib/languages/http'
import java from 'highlight.js/lib/languages/java'
import javascript from 'highlight.js/lib/languages/javascript'
import json from 'highlight.js/lib/languages/json'
import php from 'highlight.js/lib/languages/php'
import python from 'highlight.js/lib/languages/python'
import ruby from 'highlight.js/lib/languages/ruby'
import xml from 'highlight.js/lib/languages/xml'
import { marked } from 'marked'
import { docsMarkdownToHtml, taskMarkerRenderer } from '../docs/markdown.js'
import { headingIds } from '../docs/sections.js'
import { t } from '../i18n/index.js'
import { FORBIDDEN_TAGS } from '../openapi/sanitize-policy.js'
import { scrollBlock } from './a11y.js'

hljs.registerLanguage('json', json)
hljs.registerLanguage('bash', bash)
hljs.registerLanguage('http', http)
hljs.registerLanguage('xml', xml)
hljs.registerLanguage('javascript', javascript)
hljs.registerLanguage('python', python)
hljs.registerLanguage('php', php)
hljs.registerLanguage('go', go)
hljs.registerLanguage('ruby', ruby)
hljs.registerLanguage('java', java)
hljs.registerLanguage('csharp', csharp)

function sanitize(html) {
  return DOMPurify.sanitize(html, { USE_PROFILES: { html: true }, FORBID_TAGS: FORBIDDEN_TAGS })
}

marked.use({ renderer: taskMarkerRenderer })

// marked keeps an HTML block raw up to the next blank line: isolated tags let it parse the
// Markdown between them.
function isolateDetailsTags(source) {
  return String(source)
    .replace(/<summary[^>]*>[\s\S]*?<\/summary>/gi, (m) => `\n\n${m}\n\n`)
    .replace(/<\/?details[^>]*>/gi, (m) => `\n\n${m}\n\n`)
}

function scrollableFences(root) {
  for (const pre of root.querySelectorAll('pre')) scrollBlock(pre, t('a11y.scrollable.code'))
  return root
}

const FOCUSABLE = 'a[href], button, input, select, textarea, summary, [tabindex]'
let inPageLinksFollowed = false

function followInPageLinks() {
  if (inPageLinksFollowed) return
  inPageLinksFollowed = true
  document.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.button !== 0) return
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    const link = event.target.closest?.('.md-content a[href^="#"]')
    const href = link?.getAttribute('href')
    if (!href || href.startsWith('#/')) return
    event.preventDefault()
    let id
    try {
      id = decodeURIComponent(href.slice(1))
    } catch {
      return
    }
    const target = id ? document.getElementById(id) : null
    if (!target) return
    if (!target.matches(FOCUSABLE)) target.tabIndex = -1
    target.scrollIntoView({ block: 'start' })
    target.focus({ preventScroll: true })
  })
}

export function markdownBlock(source) {
  if (!source) return null
  followInPageLinks()
  const div = document.createElement('div')
  div.className = 'md-content'
  div.innerHTML = sanitize(marked.parse(isolateDetailsTags(source), { async: false }))
  return scrollableFences(div)
}

export function docsMarkdownBlock(source) {
  if (!source) return null
  followInPageLinks()
  const div = document.createElement('div')
  div.className = 'md-content'
  div.innerHTML = sanitize(docsMarkdownToHtml(isolateDetailsTags(source)))
  return scrollableFences(div)
}

export function htmlBlock(source) {
  followInPageLinks()
  const div = document.createElement('div')
  div.className = 'md-content'
  div.innerHTML = sanitize(String(source ?? ''))
  return scrollableFences(div)
}

const INLINE_CACHE_MAX = 2000
// Keyed by source alone: a DOMPurify hook or a context-dependent marked option would serve
// stale spans.
const inlineCache = new Map()

export function markdownInline(source) {
  if (!source) return null
  followInPageLinks()
  const key = String(source)
  let built = inlineCache.get(key)
  if (!built) {
    built = document.createElement('span')
    built.className = 'md-content'
    built.innerHTML = sanitize(marked.parseInline(key, { async: false }))
    if (inlineCache.size >= INLINE_CACHE_MAX) inlineCache.clear()
    inlineCache.set(key, built)
  }
  return built.cloneNode(true)
}

export function highlightCode(root) {
  for (const block of root.querySelectorAll('pre code')) hljs.highlightElement(block)
}

export function highlightSource(code, language) {
  return sanitize(hljs.highlight(String(code), { language }).value)
}

export function prettyJson(textBody) {
  try {
    return JSON.stringify(JSON.parse(textBody), null, 2)
  } catch {
    return null
  }
}

export function decorateHeadings(root, makeHref) {
  const nextId = headingIds()
  for (const heading of root.querySelectorAll('h1, h2, h3, h4')) {
    const id = nextId(heading.textContent)
    heading.id = id
    const link = document.createElement('a')
    link.href = makeHref(id)
    link.textContent = '¶'
    link.className = 'md-anchor'
    link.setAttribute('aria-hidden', 'true')
    link.tabIndex = -1
    heading.append(link)
  }
}
