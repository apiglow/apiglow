import { createHash } from 'node:crypto'
import { glob, readFile, writeFile } from 'node:fs/promises'
import { isAbsolute, relative, resolve as resolvePath } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import {
  applyBaseline,
  findingsOf,
  fingerprinted,
  prunedBaseline,
  readBaseline,
  toBaseline,
} from '../src/audit/baseline.js'
import { readAuditConfig } from '../src/audit/config.js'
import { sourceIndex, sourcePointer } from '../src/audit/positions.js'
import { auditSchema } from '../src/audit/engine.js'
import { SEVERITIES } from '../src/audit/constants.js'
import { FAIL_ON, GRADE_ORDER, atOrAbove, gateResults } from '../src/audit/gate.js'
import { hostConfig } from '../src/config.js'
import {
  SARIF_RESULT_CAP,
  toAuditAnnotations,
  toAuditCodeQuality,
  toAuditSarif,
} from '../src/export/audit-ci.js'
import { RULES } from '../src/audit/rules/index.js'
import { toAuditJson, toAuditRulesJson } from '../src/export/audit-json.js'
import { toAuditMarkdown } from '../src/export/audit-markdown.js'
import { toAuditRuleText, toAuditText } from '../src/export/audit-text.js'
import { useDictionary } from '../src/i18n/index.js'
import { normalizeSpecsConfig } from '../src/specs.js'
import { CliError, catalog, loadSpecModel, refUrl } from './cli-support.mjs'

const FORMATS = ['text', 'json', 'markdown', 'sarif', 'github', 'codequality']

const LISTED = 20

// Requires `://`: `C:\…` is a Windows path, not a URL with the scheme `c`.
const IS_URL = /^[a-z][a-z0-9+.-]*:\/\//i

const FETCH_TIMEOUT = 30

const GLOB = /[*?[\]{}]/

const SKIPPED_DIRECTORIES = /(^|[\\/])(node_modules|\.git)$/

export async function audit({
  config: raw,
  base = pathToFileURL(`${process.cwd()}/`),
  files,
} = {}) {
  const config = hostConfig(raw)
  const warnings = []
  let specsConfig
  try {
    specsConfig = files ? filesConfig(files) : normalizeSpecsConfig(config.openapi)
  } catch (err) {
    throw new CliError(err.message)
  }
  for (const warning of specsConfig.warnings) warnings.push(warning)
  const audits = []
  for (const spec of specsConfig.specs) {
    const { loaded, config: effective } = await loadSpecModel(config, spec, {
      multi: specsConfig.multi,
      base,
      warnings,
      anyContent: true,
    })
    const { config: rules, errors } = readAuditConfig(effective.audit)
    if (errors.length) {
      const prefix = specsConfig.multi || files ? `spec "${spec.id}": ` : ''
      throw new CliError(errors.map((error) => `${prefix}${error}`).join('\n'))
    }
    const source = spec.url?.startsWith('file:') ? fileURLToPath(spec.url) : (spec.url ?? 'inline')
    const report = auditSchema({ ...loaded, config: rules })
    const url = spec.url ? refUrl(spec.url, base) : null
    audits.push({
      id: spec.id,
      source,
      report: url?.protocol === 'file:' ? await placed(report, url) : report,
    })
  }
  return { audits, warnings }
}

function filesConfig(files) {
  const specs = files.map(({ id, url }) => ({ ...normalizeSpecsConfig({ url }).specs[0], id }))
  return { multi: false, specs, warnings: [] }
}

const TEXT_PLACED = 'document-syntax'

async function placed(report, rootUrl) {
  const files = new Map()
  const open = async (url) => {
    if (!files.has(url.href)) {
      try {
        const text = await readFile(url, 'utf8')
        const { document, locate } = sourceIndex(text)
        files.set(url.href, { document, file: displayPath(url), locate })
      } catch {
        files.set(url.href, null)
      }
    }
    return files.get(url.href)
  }
  const root = await open(rootUrl)
  if (!root) return report
  const targets = new Map()
  const loadDocument = (target, from) => {
    const url = new URL(target, from ?? rootUrl)
    const entry = targets.get(url.href)
    return entry ? { file: url.href, document: entry.document } : null
  }
  await collectTargets(root.document, rootUrl, open, targets)
  const where = (file, pointer) => {
    const entry = file ? targets.get(file) : root
    return entry ? { file: entry.file, ...entry.locate(pointer) } : null
  }
  const categories = report.categories.map((category) => ({
    ...category,
    findings: category.findings.map((finding) => {
      if (finding.ruleId === TEXT_PLACED) {
        const { line, column } = finding.params
        return { ...finding, position: { file: root.file, line, column } }
      }
      const { file, pointer, refs } = sourcePointer(finding.dataPath, {
        document: root.document,
        loadDocument,
      })
      const position = where(file, pointer)
      if (!position) return finding
      const via = refs.map((ref) => where(ref.file, ref.pointer)).filter(Boolean)
      return { ...finding, position, ...(via.length ? { via } : {}) }
    }),
  }))
  return { ...report, categories }
}

async function collectTargets(document, url, open, targets) {
  const pending = [[document, url]]
  while (pending.length) {
    const [node, base] = pending.pop()
    for (const ref of refsIn(node)) {
      const [target] = ref.split('#')
      if (!target) continue
      const next = new URL(target, base)
      if (next.protocol !== 'file:' || targets.has(next.href)) continue
      const entry = await open(next)
      targets.set(next.href, entry)
      if (entry) pending.push([entry.document, next])
    }
  }
}

function* refsIn(node, seen = new Set()) {
  if (!node || typeof node !== 'object' || seen.has(node)) return
  seen.add(node)
  if (typeof node.$ref === 'string') yield node.$ref
  for (const value of Object.values(node)) yield* refsIn(value, seen)
}

function displayPath(url) {
  const path = fileURLToPath(url)
  const rel = relative(process.cwd(), path)
  return rel && !rel.startsWith('..') && !isAbsolute(rel) ? rel : path
}

const USAGE = `Usage: apiglow audit <spec>... [options]
       apiglow audit --config <file> [options]
       apiglow audit --explain <rule> | --list-rules [--language <code>]

  <spec>             path or URL of the OpenAPI document (JSON or YAML), or a
                     quoted pattern ('apis/**/openapi.{yaml,json}'); several
                     schemas are audited each under its path
  --fail-on-unmatched-globs
                     stop when a pattern matches no file (default: a warning)
  --config           the JSON config the host page inlines in #api-doc-config:
                     its overlays, hidden operations, rule configuration
                     (audit) and every spec it declares
  --audit-config     a JSON file holding the rule configuration alone
                     ({ "rules": …, "overrides": … }); replaces the config's
                     own audit block
  --fail-on          error | warning | info | none: fail on a finding this
                     severe or worse (default: error)
  --min-grade        A | B | C | D | F: fail below this grade
  --min-score        0-100: fail below this score
  --baseline         a baseline file: --fail-on only counts findings it does not list
  --write-baseline   write the current findings to this file and pass
  --prune-baseline   with --baseline: write it to this file without the entries
                     no finding matches any more (stale)
  --allow-stale-baseline
                     with --baseline: do not fail on stale entries
  --format           text | json | markdown | sarif | github | codequality
                     (default: text)
  --output           write the report to this file instead of stdout
  --report           <format>=<file>: also write the report in this format to
                     this file; repeatable. With --report alone, stdout stays
                     empty unless --format or --output asks for a report too
  --min-severity     error | warning | info: list only the findings this severe
                     or worse, in every report (default: info)
  --only-new         with --baseline: list only the findings it does not know
  --language         en | fr: language of the report (default: en)
  --offline          never fetch: a schema, a $ref or an overlay behind a URL
                     stops the run
  --fetch-timeout    seconds to wait for each fetched document (default: ${FETCH_TIMEOUT})
  --explain          print one rule — why it matters, how to fix it, its
                     severity — and audit nothing
  --list-rules       print every rule as JSON (format apiglow-audit-rules) and
                     audit nothing

Exit status: 0 passed, 1 a check failed, 2 the audit could not run.`

export async function main(args) {
  const { values, positionals } = parse(args)
  if (values.help) return { stdout: USAGE }
  if (values.explain !== undefined || values['list-rules']) return describeRules(values, args)
  const options = checkOptions(values, positionals)
  useDictionary(values.language, await catalog(values.language))

  const input = !positionals.length
    ? await fromConfig(values.config)
    : positionals.length === 1 && (IS_URL.test(positionals[0]) || !GLOB.test(positionals[0]))
      ? fromSpec(positionals[0])
      : await fromFiles(positionals, { strict: values['fail-on-unmatched-globs'] })
  if (values['audit-config'])
    input.config = { ...input.config, audit: await auditConfigFile(values['audit-config']) }
  const { audits, warnings } = await fetching(options.fetch, () => audit(input))
  warnings.unshift(...(input.warnings ?? []))
  const known = values.baseline ? await baselineFile(values.baseline) : null

  const results = audits.map(({ id, source, report: graded }) => {
    const report = fingerprinted(id, graded, fingerprintOf)
    const applied = known ? applyBaseline(report, known[id]) : null
    const marked = applied?.report ?? report
    const fresh = applied?.fresh ?? findingsOf(report)
    const gates = values['write-baseline']
      ? []
      : gateResults(report, { findings: fresh, ...options })
    const stale = (applied?.stale ?? []).map((entry) => ({ spec: id, ...entry }))
    return { id, source, report: marked, fresh, gates, passed: gates.every((g) => g.passed), stale }
  })
  const staleCheck = known ? checkStale(results, known, values) : null
  const passed = results.every((result) => result.passed) && (staleCheck?.passed ?? true)

  const context = {
    passed,
    baseline: Boolean(known),
    stale: staleCheck?.stale,
    tool: { name: 'apiglow', ...(await toolManifest()) },
  }
  let stdout = ''
  const listed = results.map((result) => listing(result, options))
  for (const { format, file } of options.reports) {
    const output = render(listed, { format, ...context })
    if (file) await write(file, output)
    else stdout = output.replace(/\n$/, '')
  }
  const notes = warnings.map((warning) => `warning: ${warning}`)
  if (options.reports.some((target) => target.format === 'sarif'))
    notes.push(...sarifCapLines(listed))
  if (values['write-baseline']) {
    const baseline = toBaseline(results)
    await write(values['write-baseline'], `${JSON.stringify(baseline, null, 2)}\n`)
    const count = results.reduce((sum, result) => sum + findingsOf(result.report).length, 0)
    notes.push(`Baseline of ${count} finding(s) written to ${values['write-baseline']}`)
  } else {
    const multi = results.length > 1
    notes.push(...verdictLines(results, { multi, options, known, staleCheck }))
  }
  if (values['prune-baseline']) {
    const pruned = prunedBaseline(results)
    await write(values['prune-baseline'], `${JSON.stringify(pruned, null, 2)}\n`)
    notes.push(
      `Baseline pruned of ${staleCheck.stale.length} stale entr(ies), written to ${values['prune-baseline']}`,
    )
  }

  return {
    stdout,
    stderr: notes.join('\n'),
    code: passed ? 0 : 1,
  }
}

function parse(args) {
  try {
    return parseArgs({
      args,
      allowPositionals: true,
      options: {
        config: { type: 'string' },
        'fail-on': { type: 'string', default: 'error' },
        'min-grade': { type: 'string' },
        'min-score': { type: 'string' },
        'audit-config': { type: 'string' },
        baseline: { type: 'string' },
        'write-baseline': { type: 'string' },
        'prune-baseline': { type: 'string' },
        'allow-stale-baseline': { type: 'boolean', default: false },
        format: { type: 'string' },
        output: { type: 'string' },
        report: { type: 'string', multiple: true, default: [] },
        'min-severity': { type: 'string' },
        'only-new': { type: 'boolean', default: false },
        language: { type: 'string', default: 'en' },
        'fail-on-unmatched-globs': { type: 'boolean', default: false },
        offline: { type: 'boolean', default: false },
        'fetch-timeout': { type: 'string' },
        explain: { type: 'string' },
        'list-rules': { type: 'boolean', default: false },
        help: { type: 'boolean', default: false },
      },
    })
  } catch (err) {
    throw new CliError(`${err.message}\n\n${USAGE}`)
  }
}

async function describeRules(values, args) {
  const refuse = (message) => {
    throw new CliError(`${message}\n\n${USAGE}`)
  }
  if (values.explain !== undefined && values['list-rules']) {
    refuse('--explain and --list-rules do not combine')
  }
  const own = new Set(['--explain', '--list-rules', '--language', values.explain, values.language])
  const other = args.find((arg) => !own.has(arg) && !/^--(explain|language)=/.test(arg))
  if (other !== undefined) refuse(`${other}: --explain and --list-rules audit nothing`)
  useDictionary(values.language, await catalog(values.language))
  if (values['list-rules']) {
    const { version } = await toolManifest()
    return { stdout: toAuditRulesJson(RULES, { tool: { name: 'apiglow', version } }).trimEnd() }
  }
  const rule = RULES.find((entry) => entry.id === values.explain)
  if (!rule) {
    const near = RULES.map((entry) => entry.id).filter((id) => id.includes(values.explain))
    refuse(
      `no rule "${values.explain}"${near.length ? ` — did you mean ${near.slice(0, 5).join(', ')}?` : ''} (--list-rules lists them all)`,
    )
  }
  return { stdout: toAuditRuleText(rule).trimEnd() }
}

function checkOptions(values, positionals) {
  const refuse = (message) => {
    throw new CliError(`${message}\n\n${USAGE}`)
  }
  if (!positionals.length && !values.config) refuse('a schema or --config is required')
  if (positionals.length && values.config) refuse('a schema or --config, not both')
  if (values.baseline && values['write-baseline']) {
    refuse('--baseline and --write-baseline do not combine: writing records every finding')
  }
  for (const name of ['prune-baseline', 'allow-stale-baseline', 'only-new']) {
    if (values[name] && !values.baseline) refuse(`--${name} needs a --baseline`)
  }
  const oneOf = (name, allowed) => {
    if (values[name] !== undefined && !allowed.includes(values[name])) {
      refuse(`--${name} must be one of ${allowed.join(', ')}, got "${values[name]}"`)
    }
  }
  oneOf('fail-on', FAIL_ON)
  oneOf('min-grade', GRADE_ORDER)
  oneOf('format', FORMATS)
  oneOf('min-severity', SEVERITIES)
  const minSeverity = values['min-severity']
  const failOn = values['fail-on']
  if (
    minSeverity &&
    failOn !== 'none' &&
    SEVERITIES.indexOf(failOn) > SEVERITIES.indexOf(minSeverity)
  ) {
    refuse(
      `--fail-on ${failOn} would fail on findings --min-severity ${minSeverity} leaves out of the report`,
    )
  }
  let minScore
  if (values['min-score'] !== undefined) {
    minScore = Number(values['min-score'])
    if (!/^\d+$/.test(values['min-score']) || minScore > 100) {
      refuse(`--min-score must be an integer from 0 to 100, got "${values['min-score']}"`)
    }
  }
  let timeout = FETCH_TIMEOUT
  if (values['fetch-timeout'] !== undefined) {
    timeout = Number(values['fetch-timeout'])
    if (!/^\d+(\.\d+)?$/.test(values['fetch-timeout']) || timeout <= 0) {
      refuse(
        `--fetch-timeout must be a number of seconds above 0, got "${values['fetch-timeout']}"`,
      )
    }
  }
  if (values.offline) {
    const remote = positionals.find(
      (positional) => IS_URL.test(positional) && !/^file:/i.test(positional),
    )
    if (remote) refuse(`--offline: ${remote} is a URL`)
  }
  return {
    fetch: { offline: values.offline, timeout },
    failOn,
    minGrade: values['min-grade'],
    minScore,
    minSeverity,
    onlyNew: values['only-new'],
    reports: reportTargets(values, refuse),
  }
}

function reportTargets(values, refuse) {
  const targets = []
  if (values.format !== undefined || values.output !== undefined || !values.report.length) {
    targets.push({ format: values.format ?? 'text', file: values.output ?? null })
  }
  for (const value of values.report) {
    const at = value.indexOf('=')
    const format = value.slice(0, at)
    const file = value.slice(at + 1)
    if (at < 1 || !file) refuse(`--report takes <format>=<file>, got "${value}"`)
    if (!FORMATS.includes(format)) {
      refuse(`--report format must be one of ${FORMATS.join(', ')}, got "${format}"`)
    }
    targets.push({ format, file })
  }
  const files = targets.filter((target) => target.file).map((target) => resolvePath(target.file))
  const twice = files.find((file, i) => files.indexOf(file) !== i)
  if (twice) refuse(`two reports would be written to ${twice}`)
  return targets
}

function fromSpec(spec) {
  const url = !IS_URL.test(spec) && isAbsolute(spec) ? pathToFileURL(spec).href : spec
  return { config: { openapi: { url } } }
}

// The loader turns an unreadable overlay into a warning, so `refused` is checked even after a run
// that succeeded.
async function fetching({ offline, timeout }, run) {
  const platform = globalThis.fetch
  let refused = null
  globalThis.fetch = (input, init = {}) => {
    const url = String(input?.url ?? input)
    if (offline) {
      refused ??= url
      return Promise.reject(new Error(`--offline: ${url} would be fetched`))
    }
    // Not `AbortSignal.timeout()`: this reason, naming the URL and the option, is the error the
    // run stops on.
    const controller = new AbortController()
    setTimeout(
      () =>
        controller.abort(new Error(`no answer from ${url} within ${timeout} s (--fetch-timeout)`)),
      timeout * 1000,
    ).unref()
    const signal = init.signal
      ? AbortSignal.any([init.signal, controller.signal])
      : controller.signal
    return platform(input, { ...init, signal })
  }
  try {
    const result = await run()
    if (refused) throw new CliError(`--offline: ${refused} would be fetched`)
    return result
  } catch (err) {
    if (refused) throw new CliError(`--offline: ${refused} would be fetched`)
    throw err
  } finally {
    globalThis.fetch = platform
  }
}

async function fromFiles(patterns, { strict }) {
  const files = []
  const ids = new Set()
  const warnings = []
  for (const pattern of patterns) {
    const literal = IS_URL.test(pattern) || !GLOB.test(pattern)
    const matches = literal ? [pattern] : (await Array.fromAsync(glob(pattern, { exclude }))).sort()
    if (!matches.length) {
      if (strict) throw new CliError(`no file matches "${pattern}"`)
      warnings.push(`no file matches "${pattern}"`)
    }
    for (const match of matches) {
      const url = IS_URL.test(match)
        ? match
        : isAbsolute(match)
          ? pathToFileURL(match).href
          : match.replaceAll('\\', '/')
      const id = IS_URL.test(match)
        ? match
        : relative(process.cwd(), resolvePath(match)).replaceAll('\\', '/')
      if (ids.has(id)) continue
      ids.add(id)
      files.push({ id, url })
    }
  }
  if (!files.length)
    throw new CliError(`no file matches ${patterns.map((p) => `"${p}"`).join(', ')}`)
  return { config: {}, files, warnings }
}

const exclude = (name) => SKIPPED_DIRECTORIES.test(name)

function fingerprintOf(identity) {
  return createHash('sha256').update(identity).digest('hex')
}

// `../package.json` must resolve from `scripts/` and from the bundled `dist/cli.js` alike.
async function toolManifest() {
  try {
    const { version, homepage } = JSON.parse(
      await readFile(new URL('../package.json', import.meta.url), 'utf8'),
    )
    return { version, homepage }
  } catch {
    return { version: '', homepage: '' }
  }
}

async function auditConfigFile(path) {
  try {
    return JSON.parse(await readFile(resolvePath(path), 'utf8'))
  } catch (err) {
    throw new CliError(`--audit-config ${path} could not be read: ${err.message}`)
  }
}

async function fromConfig(path) {
  const configPath = resolvePath(path)
  try {
    const config = JSON.parse(await readFile(configPath, 'utf8'))
    return { config, base: pathToFileURL(configPath) }
  } catch (err) {
    throw new CliError(`--config ${path} could not be read: ${err.message}`)
  }
}

async function baselineFile(path) {
  try {
    return readBaseline(JSON.parse(await readFile(resolvePath(path), 'utf8')))
  } catch (err) {
    throw new CliError(`--baseline ${path} could not be read: ${err.message}`)
  }
}

async function write(path, content) {
  try {
    await writeFile(resolvePath(path), content, 'utf8')
  } catch (err) {
    throw new CliError(`${path} could not be written: ${err.message}`)
  }
}

function listing(result, { minSeverity, onlyNew }) {
  if (!minSeverity && !onlyNew) return result
  const floor = SEVERITIES.indexOf(minSeverity ?? 'info')
  const omitted = { lessSevere: 0, known: 0 }
  const kept = (finding) => {
    if (SEVERITIES.indexOf(finding.severity) > floor) omitted.lessSevere++
    else if (onlyNew && finding.known) omitted.known++
    else return true
    return false
  }
  const categories = result.report.categories.map((category) => ({
    ...category,
    findings: category.findings.filter(kept),
  }))
  return { ...result, report: { ...result.report, categories }, omitted }
}

function render(results, { format, passed, baseline, stale, tool }) {
  if (format === 'json') {
    return toAuditJson(results, {
      passed,
      baseline,
      stale,
      tool: { name: tool.name, version: tool.version },
    })
  }
  if (format === 'sarif') return toAuditSarif(results, { tool, baseline })
  if (format === 'github') return toAuditAnnotations(results)
  if (format === 'codequality') return toAuditCodeQuality(results)
  const multi = results.length > 1
  return results
    .map(({ id, report, omitted }) => {
      const body =
        format === 'markdown'
          ? toAuditMarkdown(report, { omitted })
          : toAuditText(report, { omitted })
      return multi ? `${format === 'markdown' ? `<!-- spec: ${id} -->` : `[${id}]`}\n${body}` : body
    })
    .join('\n')
}

function checkStale(results, known, values) {
  const audited = new Set(results.map((result) => result.id))
  const stale = [
    ...results.flatMap((result) => result.stale),
    ...Object.entries(known)
      .filter(([spec]) => !audited.has(spec))
      .flatMap(([spec, rules]) =>
        Object.entries(rules).flatMap(([ruleId, paths]) =>
          paths.map((dataPath) => ({ spec, ruleId, dataPath })),
        ),
      ),
  ]
  const pruned = Boolean(values['prune-baseline'])
  const allowed = values['allow-stale-baseline']
  return { stale, pruned, allowed, passed: !stale.length || pruned || allowed }
}

function verdictLines(results, { multi, options, known, staleCheck }) {
  const lines = []
  for (const { id, fresh, gates } of results) {
    const prefix = multi ? `[${id}] ` : ''
    for (const gate of gates) {
      lines.push(`${prefix}${gate.passed ? 'PASS' : 'FAIL'}  ${describeGate(gate, known)}`)
    }
    const failOn = gates.find((gate) => gate.gate === 'fail-on' && !gate.passed)
    if (!failOn) continue
    const failing = atOrAbove(fresh, options.failOn)
    for (const finding of failing.slice(0, LISTED)) {
      const place = finding.position
        ? `${finding.position.file}:${finding.position.line}:${finding.position.column}`
        : null
      const where = [place, finding.location, finding.dataPath].filter(Boolean).join(' · ')
      lines.push(`${prefix}  ${finding.severity} ${finding.ruleId} — ${where}`)
    }
    if (failing.length > LISTED) {
      lines.push(`${prefix}  … and ${failing.length - LISTED} more, all in the report`)
    }
  }
  if (staleCheck) lines.push(...staleLines(staleCheck, multi ? null : results[0]?.id))
  const failed = results.some((result) => !result.passed) || staleCheck?.passed === false
  lines.push(failed ? 'Audit failed' : 'Audit passed')
  return lines
}

function sarifCapLines(results) {
  const multi = results.length > 1
  return results
    .map(({ id, report }) => ({ id, count: findingsOf(report).length }))
    .filter(({ count }) => count > SARIF_RESULT_CAP)
    .map(
      ({ id, count }) =>
        `${multi ? `[${id}] ` : ''}sarif: ${SARIF_RESULT_CAP} of ${count} results written, new and most severe first — GitHub reads no more per run`,
    )
}

function staleLines({ stale, pruned, allowed }, only) {
  if (!stale.length) return ['PASS  --baseline: no stale entry']
  const count = `${stale.length} stale entr(ies), findings it lists that no longer occur`
  const verdict = pruned
    ? `PASS  --baseline: ${count} — pruned`
    : allowed
      ? `PASS  --baseline: ${count} — allowed by --allow-stale-baseline`
      : `FAIL  --baseline: ${count} — drop them with --prune-baseline <file>`
  const lines = [verdict]
  for (const { spec, ruleId, dataPath } of stale.slice(0, LISTED)) {
    lines.push(`  stale ${ruleId} — ${spec === only ? '' : `[${spec}] `}${dataPath}`)
  }
  if (stale.length > LISTED) lines.push(`  … and ${stale.length - LISTED} more`)
  return lines
}

function describeGate(gate, known) {
  switch (gate.gate) {
    case 'fail-on':
      return `--fail-on ${gate.threshold}: ${gate.actual} ${known ? 'new ' : ''}finding(s) at this severity or above`
    case 'min-grade':
      return `--min-grade ${gate.threshold}: grade ${gate.actual ?? 'none (nothing to grade)'}`
    default:
      return `--min-score ${gate.threshold}: score ${gate.actual ?? 'none (nothing to grade)'}`
  }
}
