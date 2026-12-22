import { stripFrontmatter } from '../docs/markdown.js'
import { htmlToText } from '../docs/sections.js'

export function docsPageBody(text, format) {
  if (format === 'html') return htmlToText(text)
  if (format === 'text') return String(text ?? '').trim()
  return stripFrontmatter(text).trim()
}

function hasTitleHeading(body) {
  const [first, second = ''] = body.split('\n')
  return /^#\s/.test(first) || /^=+\s*$/.test(second)
}

export function toDocsPageMarkdown({ title, text, format = 'markdown' }) {
  const body = docsPageBody(text, format)
  const heading = title && !hasTitleHeading(body) ? `# ${title}\n\n` : ''
  return `${heading}${body}\n`
}
