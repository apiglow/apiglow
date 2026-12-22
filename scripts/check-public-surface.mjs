import { writeFileSync } from 'node:fs'
import { read, walk } from './health/lib.mjs'

const SNAPSHOT = 'public-surface.json'

// `//` counts only after whitespace or at line start, so `https://` inside a string survives.
const stripComments = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1')

const grab = (source, re) => [...source.matchAll(re)].map((m) => m[1])

const merged = { tags: [], events: [], apidocNames: [], idbStores: [] }
for (const file of walk('src')) {
  const code = stripComments(read(file))
  merged.tags.push(...grab(code, /customElements\.define\(\s*'([^']+)'/g))
  merged.events.push(...grab(code, /new CustomEvent\(\s*'([^']+)'/g))
  merged.apidocNames.push(...grab(code, /'(apidoc[.:-][^']*)'/g))
  merged.idbStores.push(...grab(code, /\bconst STORE = '([^']+)'/g))
}

const events = new Set(merged.events)
merged.apidocNames = merged.apidocNames.filter((name) => !events.has(name))

merged.i18nKeys = Object.keys(JSON.parse(read('src/i18n/en.json')))

const current = Object.fromEntries(
  Object.entries(merged).map(([k, v]) => [k, [...new Set(v)].sort()]),
)

if (process.argv.includes('--update')) {
  writeFileSync(SNAPSHOT, `${JSON.stringify(current, null, 2)}\n`)
  console.log(`check-public-surface: snapshot updated (${SNAPSHOT})`)
  process.exit(0)
}

let previous
try {
  previous = JSON.parse(read(SNAPSHOT))
} catch {
  console.error(
    `check-public-surface: no ${SNAPSHOT} — create it once with\n  npm run check:surface -- --update`,
  )
  process.exit(1)
}

const problems = []
for (const key of Object.keys(current)) {
  const before = new Set(previous[key] ?? [])
  const after = new Set(current[key])
  for (const item of [...before].filter((x) => !after.has(x)))
    problems.push(`- removed ${key}: ${item}`)
  for (const item of [...after].filter((x) => !before.has(x)))
    problems.push(`+ added ${key}: ${item}`)
}

if (problems.length === 0) {
  const total = Object.values(current).reduce((n, list) => n + list.length, 0)
  console.log(`check-public-surface: ok (${total} frozen names)`)
} else {
  console.error(`check-public-surface: surface changed (${problems.length})`)
  for (const p of problems) console.error(`  ${p}`)
  console.error(
    '\nRemovals and renames are breaking changes: migration path + human decision.' +
      '\nAdditions are new commitments. Once decided:  npm run check:surface -- --update',
  )
  process.exitCode = 1
}
