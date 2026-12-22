import { read, walk } from './health/lib.mjs'

const violations = []
const fail = (invariant, file, line, detail) =>
  violations.push(`inv ${invariant} — ${file}:${line} — ${detail}`)

// `//` counts only after whitespace or at line start, so `https://` inside a string survives.
const stripComments = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1')

const srcFiles = walk('src')

for (const file of srcFiles) {
  const code = stripComments(read(file))
  for (const [i, line] of code.split('\n').entries()) {
    if (/\battachShadow\b|\bshadowRoot\b/.test(line)) {
      fail(15, file, i + 1, 'Shadow DOM API — components stay light DOM')
    }
  }
}

const CLASS_PREFIXES =
  /\b(?:badge|btn|alert|card|modal|drawer|menu|tabs?|table|toast|tooltip|kbd|chat|steps|timeline|collapse|checkbox|radio|toggle|range|rating|skeleton|divider|link|mask|stack|avatar|dropdown|swap|join|navbar|footer|hero|stat|countdown|diff|carousel|breadcrumbs|pagination|dock|loading|progress|indicator|fieldset|select|input|textarea|file-input|label|status|list|text|bg|border|ring|fill|stroke|size|w|h)-\$\{/

for (const file of srcFiles) {
  const code = stripComments(read(file))
  for (const [i, line] of code.split('\n').entries()) {
    if (CLASS_PREFIXES.test(line)) {
      fail(2, file, i + 1, 'template-built class name — the JIT purge deletes it')
    }
  }
}

// Trusted by construction: `sanitize()`, `highlightSource()` (sanitizes too), and SCREAMING_CASE
// static SVG constants.
const SAFE_RHS = /^(?:sanitize\(|highlightSource\(|[A-Z][A-Z0-9_]*(?:\[|\s*\?\?|$|\b))/

// Deliberately narrow: a `?` or `:` inside a branch fails the match, so a nested expression stays
// a violation.
const CONST_OPERAND = /^[A-Z][A-Z0-9_]*(?:\[[^\]]*\])?$/
const constTernary = (rhs) => {
  const parts = rhs.match(/^[^?]+\?([^?:]+):([^?:]+)$/)
  return (
    parts !== null && CONST_OPERAND.test(parts[1].trim()) && CONST_OPERAND.test(parts[2].trim())
  )
}

// Files with a helper that assigns its parameter to `innerHTML`: every caller must pass a static
// SVG constant.
const INNERHTML_WHITELIST = new Set(['src/components/dom.js', 'src/components/api-endpoint-doc.js'])

for (const file of srcFiles) {
  const code = stripComments(read(file))
  for (const [i, line] of code.split('\n').entries()) {
    if (/\bouterHTML\s*=|insertAdjacentHTML\s*\(/.test(line)) {
      fail(3, file, i + 1, 'outerHTML/insertAdjacentHTML — banned, use sanitize()')
      continue
    }
    const m = line.match(/\binnerHTML\s*=\s*(.+)$/)
    if (!m) continue
    const rhs = m[1].trim()
    if (SAFE_RHS.test(rhs) || constTernary(rhs)) continue
    if (INNERHTML_WHITELIST.has(file) && /^[a-z]\w*$/.test(rhs)) continue
    fail(3, file, i + 1, `innerHTML from "${rhs.slice(0, 40)}" — not a sanctioned shape`)
  }
}

const STORAGE_EXCEPTIONS = new Set(['src/storage/prefs.js', 'src/storage/maintenance.js'])

for (const file of srcFiles) {
  if (STORAGE_EXCEPTIONS.has(file)) continue
  const code = stripComments(read(file))
  for (const [i, line] of code.split('\n').entries()) {
    if (/\blocalStorage\s*[.[]/.test(line)) {
      fail('multi-spec', file, i + 1, 'direct localStorage — go through storage/prefs.js')
    }
  }
}

// Top-level keys of the returned literal sit at 6 spaces; nested literals are inline and must not
// match.
const panelSrc = read('src/components/api-try-it-panel.js')
const docSrc = read('src/components/api-endpoint-doc.js')
const cvStart = panelSrc.indexOf('currentValues()')
const cvBody = panelSrc.slice(cvStart, panelSrc.indexOf('applyDocEdit('))
const cvKeys = [...cvBody.matchAll(/^ {6}(\w+):/gm)].map((m) => m[1])
if (cvStart === -1 || cvKeys.length === 0) {
  fail(
    1,
    'src/components/api-try-it-panel.js',
    0,
    'currentValues() parse found no keys — fix this checker',
  )
}
const consumed = new Set([...docSrc.matchAll(/\bvalues\.(\w+)/g)].map((m) => m[1]))
if (docSrc.includes('values[location]'))
  for (const k of ['path', 'query', 'cookie']) consumed.add(k)
for (const key of cvKeys) {
  if (!consumed.has(key)) {
    fail(
      1,
      'src/components/api-endpoint-doc.js',
      0,
      `currentValues key "${key}" has no consumer in #applyTryItValues`,
    )
  }
}

const emitters = [
  'src/components/api-endpoint-doc.js',
  'src/components/schema-view.js',
  'src/components/schema-editors.js',
]
const emittedKinds = new Set(
  emitters.flatMap((f) =>
    [...read(f).matchAll(/CustomEvent\('tryit-edit'[\s\S]{0,200}?\bkind: '([a-z-]+)'/g)].map(
      (m) => m[1],
    ),
  ),
)
const FALLTHROUGH_KIND = 'param'
for (const kind of emittedKinds) {
  if (kind !== FALLTHROUGH_KIND && !panelSrc.includes(`kind === '${kind}'`)) {
    fail(
      1,
      'src/components/api-try-it-panel.js',
      0,
      `tryit-edit kind "${kind}" has no branch in applyDocEdit`,
    )
  }
}
if (emittedKinds.size === 0) {
  fail(
    1,
    'src/components/api-endpoint-doc.js',
    0,
    'tryit-edit kind parse found no emissions — fix this checker',
  )
}

const DB_ROW_OF = {
  'src/storage/history.js': 'history',
  'src/storage/scenarios.js': 'scenarios',
  'src/storage/schema-snapshot.js': 'snapshots',
}
const inventoryIds = new Set(
  [...read('src/storage/maintenance.js').matchAll(/\bid: '(\w+)'/g)].map((m) => m[1]),
)
for (const file of srcFiles) {
  const m = read(file).match(/\bDB_NAME = '([^']+)'/)
  if (!m) continue
  if (!m[1].startsWith('apidoc'))
    fail(4, file, 0, `DB name "${m[1]}" outside the apidoc prefix (architecture.md §14.11)`)
  const row = DB_ROW_OF[file]
  if (!row)
    fail(4, file, 0, 'IndexedDB database with no mapping here — add its storageInventory row first')
  else if (!inventoryIds.has(row))
    fail(4, file, 0, `inventory row "${row}" missing from storageInventory()`)
}

const exportFiles = walk('src/export')
for (const file of exportFiles) {
  const code = stripComments(read(file))
  const importsRedact = /from '\.\/redact\.js'/.test(code)
  const redactParams = [...code.matchAll(/[{,]\s*redact\s*(=\s*(?:true|false))?\s*[,}]/g)]
  if (redactParams.some(([, def]) => def !== '= true')) {
    fail(6, file, 0, 'redact parameter without a `= true` default')
  }
  if (redactParams.length > 0 && !importsRedact) {
    fail(6, file, 0, 'takes redact but never imports redact.js — hand-rolled redaction?')
  }
  if (importsRedact && redactParams.length === 0) {
    fail(6, file, 0, 'imports redact.js but exposes no redact option')
  }
}

const ruleFiles = walk('src/audit/rules').filter((f) => !f.endsWith('/index.js'))
const registered = new Set(
  [...read('src/audit/rules/index.js').matchAll(/from '\.\/([\w-]+)\.js'/g)].map((m) => m[1]),
)
for (const file of ruleFiles) {
  const name = file.split('/').at(-1).replace('.js', '')
  if (!registered.has(name)) fail(10, file, 0, 'rule file not imported by rules/index.js')
}

const arch = read('docs/architecture.md')
const s62 = arch.indexOf('### 6.2')
const s62end = arch.slice(s62 + 1).search(/\n#{2,3} /)
const archSection = s62 === -1 ? '' : arch.slice(s62, s62end === -1 ? undefined : s62 + 1 + s62end)
if (!archSection) fail(12, 'docs/architecture.md', 0, '§6.2 not found — fix this checker')
const docDbs = new Set(
  [...archSection.matchAll(/^\| `(apidoc-[\w-]+)` \| `(\w+)` \|/gm)].map((m) => `${m[1]}/${m[2]}`),
)
const codeDbs = new Set()
for (const file of walk('src/storage')) {
  const name = read(file).match(/\bDB_NAME = '([^']+)'/)?.[1]
  const store = read(file).match(/\bSTORE = '([^']+)'/)?.[1]
  if (name && store) codeDbs.add(`${name}/${store}`)
}
for (const db of codeDbs)
  if (!docDbs.has(db))
    fail(12, 'docs/architecture.md', 0, `database ${db} missing from the §6.2 table`)
for (const db of docDbs)
  if (!codeDbs.has(db))
    fail(12, 'docs/architecture.md', 0, `§6.2 documents ${db}, the code has no such database`)

const allSrc = srcFiles.map((f) => read(f)).join('\n')
const docKeys = [
  ...archSection.matchAll(/^\| `([^`]+)`(?: \/ `([^`]+)`)? \| (?:global|per spec) \|/gm),
]
  .flatMap((m) => [m[1], m[2]])
  .filter(Boolean)
for (const key of docKeys) {
  if (!allSrc.includes(`'${key}'`)) {
    fail(
      12,
      'docs/architecture.md',
      0,
      `§6.2 documents key \`${key}\`, no literal in src/ spells it`,
    )
  }
}

const contributing = read('CONTRIBUTING.md')
const e2eOnDisk = walk('tests/e2e')
  .filter((f) => f.endsWith('.spec.js'))
  .map((f) => f.split('/').at(-1))
for (const spec of e2eOnDisk) {
  if (!contributing.includes(spec))
    fail(11, 'CONTRIBUTING.md', 0, `e2e spec ${spec} missing from the feature→test map`)
}
const unitOnDisk = new Set(
  walk('tests')
    .filter((f) => f.endsWith('.test.js'))
    .map((f) => f.split('/').at(-1)),
)
for (const cited of new Set(
  [...contributing.matchAll(/`([\w-]+\.(?:spec|test)\.js)`/g)].map((m) => m[1]),
)) {
  const exists = cited.endsWith('.spec.js') ? e2eOnDisk.includes(cited) : unitOnDisk.has(cited)
  if (!exists) fail(11, 'CONTRIBUTING.md', 0, `map cites ${cited}, no such file in tests/`)
}

const workflow = read('.github/workflows/ci.yml')
const pkgScripts = JSON.parse(read('package.json')).scripts
if (!/npm (?:test|run test:coverage)\b/.test(workflow))
  fail(17, '.github/workflows/ci.yml', 0, 'unit suite not run by CI')
if (!/npm run test:e2e\b|playwright test\b/.test(workflow))
  fail(17, '.github/workflows/ci.yml', 0, 'e2e suite not run by CI')
for (const browser of ['chromium', 'firefox', 'webkit']) {
  if (!workflow.includes(`--project=${browser}`))
    fail(17, '.github/workflows/ci.yml', 0, `${browser} project not run by CI`)
}
if (!workflow.includes('check:syntax'))
  fail(17, '.github/workflows/ci.yml', 0, 'baseline syntax check (es-check) not run by CI')
// Without '.mjs', `walk()` returns only .js files and this loop passes without checking anything.
for (const file of walk('scripts', '.mjs').filter((f) => /scripts\/check-[\w-]+\.mjs$/.test(f))) {
  const base = file.split('/').at(-1)
  const wrappers = Object.entries(pkgScripts)
    .filter(([, cmd]) => cmd.includes(base))
    .map(([name]) => name)
  const wired = workflow.includes(base) || wrappers.some((name) => workflow.includes(name))
  if (!wired) fail(17, file, 0, 'check script not wired into .github/workflows/ci.yml')
}

const HAS_LETTER = /[a-zA-Z]/
const PLACEHOLDER_EXAMPLES = new Set([
  'https://example.com/hooks/…',
  'https://api.example.com/v1',
  'X-Header',
])

for (const file of walk('src/components')) {
  const code = stripComments(read(file))
  for (const [i, line] of code.split('\n').entries()) {
    for (const m of line.matchAll(/\btext\('([^']*)'\)/g)) {
      if (HAS_LETTER.test(m[1])) {
        fail(5, file, i + 1, `hardcoded text node "${m[1]}" — every UI string goes through t()`)
      }
    }
    const attr = line.match(
      /\.(?:title|placeholder|ariaLabel)\s*=\s*'([^']*)'|setAttribute\('(?:title|placeholder|aria-label)',\s*'([^']*)'/,
    )
    const value = attr?.[1] ?? attr?.[2]
    if (value && HAS_LETTER.test(value) && !PLACEHOLDER_EXAMPLES.has(value)) {
      fail(5, file, i + 1, `hardcoded user-visible attribute "${value}" — use t()`)
    }
  }
}

const BUDGET_CEILINGS = {
  'tests/e2e/perf.spec.js': {
    BUDGET_MS: 1000,
    MAX_BLOCKING_TASK_MS: 500,
    SEARCH_BUDGET_MS: 400,
    DEEP_BODY_BUDGET_MS: 400,
    DOCS_PAGE_BUDGET_MS: 400,
  },
  'scripts/check-dist.mjs': {
    MAX_JS_BYTES: 1_200_000,
    MAX_CSS_BYTES: 300_000,
    MAX_AUDIT_JS_BYTES: 340_000,
    MAX_READER_JS_BYTES: 160_000,
  },
}

for (const [file, ceilings] of Object.entries(BUDGET_CEILINGS)) {
  const code = read(file)
  for (const [name, ceiling] of Object.entries(ceilings)) {
    const m = code.match(new RegExp(`\\bconst ${name} = ([\\d_]+)\\b`))
    if (!m) {
      fail(18, file, 0, `budget constant ${name} is gone — a deleted budget is an infinite one`)
      continue
    }
    const value = Number(m[1].replaceAll('_', ''))
    if (value > ceiling) {
      fail(18, file, 0, `${name} loosened to ${value} (ceiling ${ceiling}) — raise it here too`)
    }
  }
}

const HOST_CONFIG_READERS = new Set(['src/app.js', 'src/boot-prefetch.js'])
const HOST_CONFIG_RE = /['"`]api-doc-config['"`]|\bAPI_DOC_CONFIG\b/

for (const file of srcFiles) {
  if (HOST_CONFIG_READERS.has(file)) continue
  const code = stripComments(read(file))
  for (const [i, line] of code.split('\n').entries()) {
    if (HOST_CONFIG_RE.test(line)) {
      fail(9, file, i + 1, 'host config read outside app.js — the core never sees it (rule 10)')
    }
  }
}

const NORMALIZATION = new Set([
  'src/openapi/model.js',
  'src/openapi/loader.js',
  'src/openapi/swagger2.js',
])
const VERSION_BRANCH_RE =
  /\bisV3\d?\b|\bisSwagger2\b|\bsourceVersion\s*(?:===|!==|==|!=|>=|<=|>|<|\.startsWith|\.match)|\bopenapi\s*(?:===|!==)\s*['"`]3|['"`]3\.[012]['"`]\s*(?:===|!==|==|!=)|(?:===|!==|==|!=)\s*['"`]3\.[012]/

for (const file of srcFiles) {
  if (NORMALIZATION.has(file)) continue
  const code = stripComments(read(file))
  for (const [i, line] of code.split('\n').entries()) {
    if (VERSION_BRANCH_RE.test(line)) {
      fail(9, file, i + 1, 'version branch outside normalization — absorb it in model.js (rule 6)')
    }
  }
}

{
  const { extractDemoConfig, demoConfigDelta } = await import('./health/demo-parity.mjs')
  try {
    const dev = extractDemoConfig(read('index.html'))
    const cdn = extractDemoConfig(read('demo/cdn-install.html'))
    for (const path of demoConfigDelta(dev, cdn)) {
      fail(19, 'demo/cdn-install.html', 0, `config diverges from index.html at \`${path}\``)
    }
  } catch (err) {
    fail(19, 'index.html', 0, `demo config unreadable: ${err.message}`)
  }
}

{
  const PINNED_RUNTIME_DEPS = [
    '@apidevtools/json-schema-ref-parser',
    'dompurify',
    'highlight.js',
    'json-p3',
    'marked',
    'yaml',
  ]
  const actual = Object.keys(JSON.parse(read('package.json')).dependencies ?? {}).sort()
  if (actual.join(' ') !== PINNED_RUNTIME_DEPS.join(' ')) {
    fail(
      20,
      'package.json',
      0,
      `runtime dependencies are [${actual.join(', ')}] — the pinned set is [${PINNED_RUNTIME_DEPS.join(', ')}]; changing it is a human checkpoint (§14.2), recorded here`,
    )
  }
}

if (violations.length) {
  console.error(`check-invariants: ${violations.length} violation(s)`)
  for (const v of violations) console.error(`  ${v}`)
  process.exitCode = 1
} else {
  console.log('check-invariants: ok')
}
