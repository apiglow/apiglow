import { CATEGORIES } from '../audit/constants.js'
import { t } from '../i18n/index.js'

const REPORT_FORMAT = 'apiglow-audit-report'
const REPORT_VERSION = 1

export function toAuditJson(results, { passed, baseline, stale, tool }) {
  const fired = new Map()
  const specs = results.map(({ id, source, passed: specPassed, gates, report, fresh, omitted }) => {
    for (const category of report.categories) {
      for (const finding of category.findings) fired.set(finding.ruleId, finding)
    }
    return {
      id,
      source,
      passed: specPassed,
      gates,
      ...(baseline ? { newFindings: fresh.length } : {}),
      ...(omitted ? { omitted } : {}),
      report,
    }
  })
  const rules = Object.fromEntries(
    [...fired.keys()].sort().map((ruleId) => {
      const { category } = fired.get(ruleId)
      // One literal suffix per call: with a dynamic one, the i18n test would count every key of
      // the family as used.
      const label = t(`audit.rule.${ruleId}.label`)
      const message = t(`audit.rule.${ruleId}.message`)
      const why = t(`audit.rule.${ruleId}.why`)
      const fix = t(`audit.rule.${ruleId}.fix`)
      return [ruleId, { category, label, message, why, fix }]
    }),
  )
  const report = {
    format: REPORT_FORMAT,
    version: REPORT_VERSION,
    tool,
    passed,
    ...(baseline ? { staleBaseline: stale ?? [] } : {}),
    specs,
    rules,
  }
  return `${JSON.stringify(report, null, 2)}\n`
}

const RULES_FORMAT = 'apiglow-audit-rules'
const RULES_VERSION = 1

export function toAuditRulesJson(rules, { tool }) {
  const list = {
    format: RULES_FORMAT,
    version: RULES_VERSION,
    tool,
    categories: CATEGORIES.map((id) => ({ id, label: t(`audit.category.${id}`) })),
    rules: rules.map((rule) => ({
      id: rule.id,
      category: rule.category,
      severity: rule.severity,
      label: t(`audit.rule.${rule.id}.label`),
      message: t(`audit.rule.${rule.id}.message`),
      why: t(`audit.rule.${rule.id}.why`),
      fix: t(`audit.rule.${rule.id}.fix`),
    })),
  }
  return `${JSON.stringify(list, null, 2)}\n`
}
