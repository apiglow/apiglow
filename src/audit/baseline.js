export const BASELINE_FORMAT = 'apiglow-audit-baseline'
const BASELINE_VERSION = 1

export function toBaseline(audits) {
  const specs = {}
  for (const { id, report } of [...audits].sort((a, b) => compare(a.id, b.id))) {
    const rules = {}
    for (const finding of findingsOf(report)) {
      rules[finding.ruleId] ??= []
      rules[finding.ruleId].push(finding.dataPath)
    }
    specs[id] = Object.fromEntries(
      Object.keys(rules)
        .sort(compare)
        .map((ruleId) => [ruleId, rules[ruleId].sort(compare)]),
    )
  }
  return { format: BASELINE_FORMAT, version: BASELINE_VERSION, specs }
}

export function readBaseline(document) {
  if (document?.format !== BASELINE_FORMAT) {
    throw new Error(`not an audit baseline (expected "format": "${BASELINE_FORMAT}")`)
  }
  if (document.version !== BASELINE_VERSION) {
    throw new Error(`unsupported baseline version ${JSON.stringify(document.version)}`)
  }
  const specs = document.specs
  const valid =
    specs &&
    typeof specs === 'object' &&
    Object.values(specs).every(
      (rules) =>
        rules &&
        typeof rules === 'object' &&
        Object.values(rules).every(
          (paths) => Array.isArray(paths) && paths.every((path) => typeof path === 'string'),
        ),
    )
  if (!valid) throw new Error('malformed baseline: "specs" must map spec → rule → [JSON pointer]')
  return specs
}

export function applyBaseline(report, known = {}) {
  const remaining = new Map()
  for (const [ruleId, paths] of Object.entries(known)) {
    for (const dataPath of paths) {
      const key = identity(ruleId, dataPath)
      const entry = remaining.get(key) ?? { ruleId, dataPath, left: 0 }
      entry.left++
      remaining.set(key, entry)
    }
  }
  const fresh = []
  const categories = report.categories.map((category) => ({
    ...category,
    findings: category.findings.map((finding) => {
      const entry = remaining.get(identity(finding.ruleId, finding.dataPath))
      if (!entry?.left) {
        fresh.push(finding)
        return finding
      }
      entry.left--
      return { ...finding, known: true }
    }),
  }))
  const stale = [...remaining.values()].flatMap(({ ruleId, dataPath, left }) =>
    Array.from({ length: left }, () => ({ ruleId, dataPath })),
  )
  return { report: { ...report, categories }, fresh, stale }
}

export function prunedBaseline(results) {
  return toBaseline(
    results.map(({ id, report }) => ({
      id,
      report: {
        categories: report.categories.map((category) => ({
          findings: category.findings.filter((finding) => finding.known),
        })),
      },
    })),
  )
}

export function fingerprinted(id, report, hashOf) {
  const seen = new Map()
  const categories = report.categories.map((category) => ({
    ...category,
    findings: category.findings.map((finding) => {
      const key = [id, finding.ruleId, finding.dataPath].join('\u0000')
      const occurrence = seen.get(key) ?? 0
      seen.set(key, occurrence + 1)
      return { ...finding, fingerprint: hashOf(`${key}\u0000${occurrence}`) }
    }),
  }))
  return { ...report, categories }
}

export function findingsOf(report) {
  return report.categories.flatMap((category) => category.findings)
}

const identity = (ruleId, dataPath) => `${ruleId}\n${dataPath}`

const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0)
