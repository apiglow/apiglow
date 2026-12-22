import { slugify } from '../openapi/model.js'
import { stripFrontmatter } from './markdown.js'

export function headingIds() {
  const seen = new Map()
  return (headingText) => {
    const base = slugify(headingText) || 'section'
    const count = seen.get(base) ?? 0
    seen.set(base, count + 1)
    return count === 0 ? base : `${base}-${count + 1}`
  }
}

// Same levels as `decorateHeadings`: any other heading gets no id, and its search result would
// link nowhere.
const ATX_HEADING = /^ {0,3}(#{1,4})\s+(.*?)\s*#*\s*$/
const SETEXT_UNDERLINE = /^ {0,3}(=+|-{2,})[^\S\n]*$/
const FENCE = /^ {0,3}(`{3,}|~{3,})/

const COMPONENT_TAG =
  /<\/?(?:Cards|Card|Steps|Step|Tabs|Tab)((?:[ \t]+[A-Za-z][\w-]*="[^"\n]*")*)[ \t]*>/g
const LABEL_ATTRIBUTE = /\b(?:title|label)="([^"\n]*)"/g

function inlineText(line) {
  return line
    .replace(COMPONENT_TAG, (_, attrs) =>
      [...String(attrs).matchAll(LABEL_ATTRIBUTE)].map(([, value]) => value).join(' '),
    )
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}>+\s?/, '')
    .replace(/^\s*(?:[-*+]|\d+\.)\s+/, '')
    .replace(/[*_`~]+/g, '')
    .trim()
}

function pushSection(sections, current) {
  const text = current.lines.join(' ').replace(/\s+/g, ' ').trim()
  if (!text && !current.heading) return
  sections.push({ anchor: current.anchor, heading: current.heading, text })
}

function splitMarkdown(source) {
  const nextId = headingIds()
  const sections = []
  let current = { anchor: null, heading: null, lines: [] }
  let fence = null
  for (const line of stripFrontmatter(source).split('\n')) {
    const fenceMark = FENCE.exec(line)
    if (fence) {
      if (fenceMark && line.trim().startsWith(fence)) fence = null
      else current.lines.push(line.trim())
      continue
    }
    if (fenceMark) {
      fence = fenceMark[1][0].repeat(3)
      continue
    }
    const atx = ATX_HEADING.exec(line)
    if (!atx) {
      const text = inlineText(line)
      if (!text) continue
      if (SETEXT_UNDERLINE.test(line) && current.lines.length) {
        const label = current.lines.pop()
        pushSection(sections, current)
        current = { anchor: nextId(label), heading: label, lines: [] }
        continue
      }
      current.lines.push(text)
      continue
    }
    pushSection(sections, current)
    const label = inlineText(atx[2])
    current = { anchor: nextId(label), heading: label, lines: [] }
  }
  pushSection(sections, current)
  return sections
}

const HTML_HEADING = /<h([1-4])\b[^>]*>([\s\S]*?)<\/h\1>/gi

export function htmlToText(html) {
  return String(html ?? '')
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim()
}

function splitHtml(source) {
  const nextId = headingIds()
  const html = String(source ?? '')
  const sections = []
  let cursor = 0
  let current = { anchor: null, heading: null }
  HTML_HEADING.lastIndex = 0
  let match = HTML_HEADING.exec(html)
  while (match) {
    pushSection(sections, { ...current, lines: [htmlToText(html.slice(cursor, match.index))] })
    const label = htmlToText(match[2])
    current = { anchor: nextId(label), heading: label }
    cursor = match.index + match[0].length
    match = HTML_HEADING.exec(html)
  }
  pushSection(sections, { ...current, lines: [htmlToText(html.slice(cursor))] })
  return sections
}

export function splitSections(source, format = 'markdown') {
  if (format === 'text') {
    const text = String(source ?? '')
      .replace(/\s+/g, ' ')
      .trim()
    return text ? [{ anchor: null, heading: null, text }] : []
  }
  return format === 'html' ? splitHtml(source) : splitMarkdown(source)
}
