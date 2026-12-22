import { Marked } from 'marked'
import { methodBadgeClass } from '../components/method-colors.js'
import { t } from '../i18n/index.js'
import { opHash, pageHash } from '../router.js'
import { lookupOperation } from './operations.js'
import { hasDocsPage } from './pages.js'

const FRONTMATTER = /^---[^\S\n]*\r?\n[\s\S]*?\r?\n---[^\S\n]*(?:\r?\n|$)/

export function stripFrontmatter(source) {
  return String(source ?? '').replace(FRONTMATTER, '')
}

const APIDOC_SCHEME = 'apidoc:'
const OPERATION_FENCE = 'apidoc:operation'
const PAGE_REF = 'page/'

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})[^\S\n]*(.*)$/

function readFenceRun(src) {
  // marked passes the whole remaining document for every block: test the first line before
  // splitting, or parsing turns quadratic.
  const firstBreak = src.indexOf('\n')
  if (!FENCE_OPEN.test(firstBreak === -1 ? src : src.slice(0, firstBreak))) return null
  const lines = src.split('\n')
  const blocks = []
  let cursor = 0
  while (cursor < lines.length) {
    const open = FENCE_OPEN.exec(lines[cursor])
    if (!open) break
    const fence = open[1]
    const info = open[2].trim()
    const body = []
    const closing = new RegExp(`^ {0,3}\\${fence[0]}{${fence.length},}[^\\S\\n]*$`)
    cursor += 1
    let closed = false
    while (cursor < lines.length) {
      if (closing.test(lines[cursor])) {
        closed = true
        cursor += 1
        break
      }
      body.push(lines[cursor])
      cursor += 1
    }
    if (!closed) return null
    if (info.startsWith(APIDOC_SCHEME)) return null
    blocks.push({ info, code: body.join('\n') })
  }
  if (blocks.length < 2) return null
  const consumed = lines.slice(0, cursor).join('\n')
  return { blocks, raw: cursor < lines.length ? `${consumed}\n` : consumed }
}

function fenceTab({ info, code }) {
  const [lang = '', ...rest] = info.split(/\s+/)
  const label = rest.join(' ') || lang || 'text'
  return { lang: lang.toLowerCase(), label, code }
}

const codeTabs = {
  name: 'codeTabs',
  level: 'block',
  start(src) {
    return src.match(/^ {0,3}(`{3,}|~{3,})/m)?.index
  },
  tokenizer(src) {
    const run = readFenceRun(src)
    if (!run) return undefined
    return { type: 'codeTabs', raw: run.raw, tabs: run.blocks.map(fenceTab) }
  },
  renderer(token) {
    const panels = token.tabs
      .map(
        (tab) =>
          `<pre data-tab-label="${escapeHtml(tab.label)}" data-tab-lang="${escapeHtml(tab.lang)}">` +
          `<code${tab.lang ? ` class="language-${escapeHtml(tab.lang)}"` : ''}>` +
          `${escapeHtml(tab.code)}\n</code></pre>`,
      )
      .join('')
    return `<div class="code-tabs" data-code-tabs>${panels}</div>`
  },
}

// A CommonMark link destination cannot hold a space (`apidoc:GET /pets`) unless it is wrapped in
// angle brackets.
const BARE_APIDOC_DEST = /\]\((apidoc:[^()\n<>]*)\)/g

function bracketApidocLinks(source) {
  return source.replace(BARE_APIDOC_DEST, (_, dest) => `](<${dest.trim()}>)`)
}

function methodBadge(method) {
  return `<span class="${methodBadgeClass(method)}">${escapeHtml(method)}</span>`
}

function resolveApidocRef(ref) {
  if (ref.startsWith(PAGE_REF)) {
    const slug = ref.slice(PAGE_REF.length)
    return hasDocsPage(slug) ? { href: pageHash(slug) } : null
  }
  const op = lookupOperation(ref)
  return op ? { href: opHash(op.id), method: op.method } : null
}

function brokenRef(ref, label) {
  const message = ref.startsWith(PAGE_REF)
    ? t('page.pageRef.missing', { ref: ref.slice(PAGE_REF.length) })
    : t('page.opRef.missing', { ref })
  return `<span class="apidoc-op-broken" title="${escapeHtml(message)}">${label}</span>`
}

const apidocLinkRenderer = {
  link({ href, tokens }) {
    if (!String(href ?? '').startsWith(APIDOC_SCHEME)) return false
    const ref = String(href).slice(APIDOC_SCHEME.length)
    const label = this.parser.parseInline(tokens)
    const target = resolveApidocRef(ref)
    if (!target) return brokenRef(ref, label)
    if (!target.method) return `<a href="${escapeHtml(target.href)}">${label}</a>`
    return (
      `<a class="apidoc-op-link" href="${escapeHtml(target.href)}">` +
      `${methodBadge(target.method)}${label}</a>`
    )
  },
}

function operationCard(ref) {
  const op = lookupOperation(ref)
  if (!op) {
    return `<div class="apidoc-op-card apidoc-op-card-broken">${escapeHtml(
      t('page.opRef.missing', { ref }),
    )}</div>`
  }
  const summary = op.summary
    ? `<span class="apidoc-op-summary">${escapeHtml(op.summary)}</span>`
    : ''
  const deprecated = op.deprecated
    ? `<span class="badge badge-warning badge-xs shrink-0">${escapeHtml(t('doc.deprecated'))}</span>`
    : ''
  const name = [`${op.method.toUpperCase()} ${op.path}`, op.summary].filter(Boolean).join(' — ')
  return (
    `<a class="apidoc-op-card" href="${escapeHtml(opHash(op.id))}" aria-label="${escapeHtml(name)}">` +
    `${methodBadge(op.method)}<code class="apidoc-op-path">${escapeHtml(op.path)}</code>` +
    `${summary}${deprecated}</a>`
  )
}

const operationCardsRenderer = {
  code({ text, lang }) {
    if (String(lang ?? '').trim() !== OPERATION_FENCE) return false
    const refs = String(text)
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
    if (!refs.length) return false
    return `<div class="apidoc-op-cards">${refs.map(operationCard).join('')}</div>`
  },
}

const ATTRIBUTE = /([A-Za-z][\w-]*)="([^"\n]*)"/g

function parseAttributes(source) {
  const attrs = {}
  for (const [, name, value] of String(source).matchAll(ATTRIBUTE)) attrs[name] = value
  return attrs
}

function containerPatterns(tag, child) {
  const attrs = '(?:[ \\t]+[A-Za-z][\\w-]*="[^"\\n]*")*'
  return {
    at: new RegExp(`^ {0,3}<${tag}>`, 'm'),
    open: new RegExp(`^ {0,3}<${tag}>[^\\S\\n]*$`),
    close: new RegExp(`^ {0,3}</${tag}>[^\\S\\n]*$`, 'm'),
    childOpen: new RegExp(`^ {0,3}<${child}(${attrs})[ \\t]*>[^\\S\\n]*$`, 'm'),
    childClose: new RegExp(`^ {0,3}</${child}>[^\\S\\n]*$`, 'm'),
  }
}

function readContainer(src, patterns, required) {
  // First line before anything else, as in `readFenceRun`: marked passes the whole remaining
  // document for every block.
  const firstBreak = src.indexOf('\n')
  if (firstBreak === -1 || !patterns.open.test(src.slice(0, firstBreak))) return null
  const close = patterns.close.exec(src)
  if (!close) return null
  const children = []
  let rest = src.slice(firstBreak + 1, close.index)
  for (;;) {
    const open = patterns.childOpen.exec(rest)
    if (!open) break
    const after = rest.slice(open.index + open[0].length)
    const end = patterns.childClose.exec(after)
    if (!end) return null
    const attrs = parseAttributes(open[1])
    if (required.some((name) => !attrs[name])) return null
    children.push({ attrs, body: after.slice(0, end.index) })
    rest = after.slice(end.index + end[0].length)
  }
  if (!children.length) return null
  const end = close.index + close[0].length
  return { children, raw: src.slice(0, src[end] === '\n' ? end + 1 : end) }
}

function renderCards(token) {
  const cards = token.children.map((child) => {
    const title = escapeHtml(child.attrs.title)
    const body = `<div class="md-card-body">${this.parser.parse(child.tokens)}</div>`
    const href = child.attrs.href
    const ref = href.startsWith(APIDOC_SCHEME) ? href.slice(APIDOC_SCHEME.length) : null
    const target = ref === null ? { href } : resolveApidocRef(ref)
    if (!target) {
      return (
        `<div class="md-card md-card-broken">` +
        `<span class="md-card-title">${brokenRef(ref, title)}</span>${body}</div>`
      )
    }
    return `<a class="md-card" href="${escapeHtml(target.href)}"><span class="md-card-title">${title}</span>${body}</a>`
  })
  return `<div class="md-cards" data-cards>${cards.join('')}</div>`
}

function renderSteps(token) {
  const items = token.children.map((child) => {
    const title = child.attrs.title
      ? `<p class="md-step-title">${escapeHtml(child.attrs.title)}</p>`
      : ''
    return `<li>${title}${this.parser.parse(child.tokens)}</li>`
  })
  return `<ol class="md-steps" data-steps>${items.join('')}</ol>`
}

function renderTabs(token) {
  const panels = token.children.map(
    (child) =>
      `<section data-tab-label="${escapeHtml(child.attrs.label)}">` +
      `${this.parser.parse(child.tokens)}</section>`,
  )
  return `<div class="md-prose-tabs" data-prose-tabs>${panels.join('')}</div>`
}

const PROSE_COMPONENTS = [
  { name: 'cards', tag: 'Cards', child: 'Card', required: ['title', 'href'], render: renderCards },
  { name: 'steps', tag: 'Steps', child: 'Step', required: [], render: renderSteps },
  { name: 'proseTabs', tag: 'Tabs', child: 'Tab', required: ['label'], render: renderTabs },
]

function proseComponent({ name, tag, child, required, render }) {
  const patterns = containerPatterns(tag, child)
  return {
    name,
    level: 'block',
    start(src) {
      return src.match(patterns.at)?.index
    },
    tokenizer(src) {
      const read = readContainer(src, patterns, required)
      if (!read) return undefined
      return {
        type: name,
        raw: read.raw,
        children: read.children.map(({ attrs, body }) => ({
          attrs,
          tokens: this.lexer.blockTokens(body),
        })),
      }
    },
    renderer: render,
  }
}

// marked renders a disabled <input> here, which the sanitizer strips.
export const taskMarkerRenderer = {
  checkbox: ({ checked }) => `${checked ? '☑' : '☐'} `,
}

const docsMarked = new Marked({ async: false, gfm: true })
docsMarked.use({ extensions: [codeTabs, ...PROSE_COMPONENTS.map(proseComponent)] })
docsMarked.use({
  renderer: { ...apidocLinkRenderer, ...operationCardsRenderer, ...taskMarkerRenderer },
})

export function docsMarkdownToHtml(source) {
  return docsMarked.parse(bracketApidocLinks(stripFrontmatter(source)), { async: false })
}
