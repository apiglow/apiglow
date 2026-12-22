import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const dist = fileURLToPath(new URL('../dist', import.meta.url))
const problems = []

const EXPECTED_JS = ['app.js', 'audit.js', 'cli.js', 'read-document.js']
const jsFiles = readdirSync(dist)
  .filter((f) => f.endsWith('.js'))
  .sort()
if (jsFiles.join(' ') !== EXPECTED_JS.join(' ')) {
  problems.push(
    `dist/ holds ${jsFiles.length} JS files (${jsFiles.join(', ')}) — expected exactly ${EXPECTED_JS.join(', ')}`,
  )
}

if (jsFiles.includes('cli.js')) {
  const cli = readFileSync(join(dist, 'cli.js'), 'utf8')
  if (!cli.startsWith('#!/usr/bin/env node\n')) {
    problems.push('dist/cli.js does not open with a node shebang — the `apiglow` bin needs one')
  }
}

const bundle = readFileSync(join(dist, 'app.js'), 'utf8')
for (const file of ['app.js', 'audit.js', 'read-document.js']) {
  if (readFileSync(join(dist, file), 'utf8').includes('document.currentScript')) {
    problems.push(
      `document.currentScript found in dist/${file} — rule 4 forbids it (null in an ES module)`,
    )
  }
}

if (/"audit\.rule\.[\w-]+\.why"/.test(bundle) || bundle.includes('field-without-value')) {
  problems.push('dist/app.js carries the schema audit — it ships in dist/audit.js (§14.8)')
}

// `BLOCK_AS_IMPLICIT_KEY` is an error code of the `yaml` parser that no other code in the bundle
// spells.
if (bundle.includes('BLOCK_AS_IMPLICIT_KEY')) {
  problems.push('dist/app.js carries the tolerant reader — it ships in dist/read-document.js')
}

// 35 daisyUI themes plus `apiglow` and `apiglow-dark`.
const EXPECTED_THEMES = 37
const css = readFileSync(join(dist, 'app.css'), 'utf8')
const themes = new Set(css.match(/\[data-theme=[^\]]*\]/g))
if (themes.size !== EXPECTED_THEMES) {
  problems.push(
    `dist/app.css carries ${themes.size} distinct [data-theme=…] themes — expected ${EXPECTED_THEMES}`,
  )
}

const FONT_URL = 'url(./fonts/source-serif-4-latin-wght-normal.woff2)'
if (!css.includes(FONT_URL)) {
  problems.push(`dist/app.css lost its relative font URL ${FONT_URL} (inlined or renamed?)`)
}
try {
  statSync(join(dist, 'fonts/source-serif-4-latin-wght-normal.woff2'))
} catch {
  problems.push('dist/fonts/source-serif-4-latin-wght-normal.woff2 is missing')
}

const MAX_JS_BYTES = 1_200_000
const MAX_CSS_BYTES = 300_000
const MAX_AUDIT_JS_BYTES = 340_000
const MAX_READER_JS_BYTES = 160_000
for (const [file, cap] of [
  ['app.js', MAX_JS_BYTES],
  ['app.css', MAX_CSS_BYTES],
  ['audit.js', MAX_AUDIT_JS_BYTES],
  ['read-document.js', MAX_READER_JS_BYTES],
]) {
  const size = statSync(join(dist, file)).size
  if (size > cap) {
    problems.push(`dist/${file} is ${size} bytes — over the ${cap} budget by ${size - cap}`)
  }
}

if (problems.length) {
  console.error(`check-dist: ${problems.length} problem(s)`)
  for (const p of problems) console.error(`  ${p}`)
  process.exitCode = 1
} else {
  console.log(
    `check-dist: ok (app.js, audit.js, read-document.js and the CLI, no currentScript, ${themes.size} themes)`,
  )
}
