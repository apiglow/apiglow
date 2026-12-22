import { headline, read, section, walk } from './lib.mjs'

const SHEET = 'src/styles/app.css'
const RUNTIME_EMITTED = /^hljs(-|$)/

const css = read(SHEET)

const selectors = []
for (const chunk of css.split('}')) {
  const head = chunk.slice(0, chunk.indexOf('{'))
  if (chunk.includes('{') && !head.trimStart().startsWith('@')) selectors.push(head)
}

const classes = new Set()
for (const sel of selectors) {
  for (const m of sel.matchAll(/\.(-?[A-Za-z_][\w-]*)/g)) classes.add(m[1])
}

const blob = [...walk('src'), ...walk('demo', '.html'), ...walk('demo'), ...walk('tests')]
  .map(read)
  .join('\n')

const allowlisted = [...classes].filter((c) => RUNTIME_EMITTED.test(c))
const orphans = [...classes]
  .filter((c) => !RUNTIME_EMITTED.test(c))
  .filter((c) => !new RegExp(`\\b${c.replace(/[-]/g, '\\-')}\\b`).test(blob))

headline(
  'orphan CSS classes',
  orphans.length,
  `of ${classes.size} class selectors in ${SHEET} (${allowlisted.length} hljs-* allowlisted)`,
)
section('declared but never applied', orphans)
