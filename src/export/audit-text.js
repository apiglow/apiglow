import { t } from '../i18n/index.js'
import {
  identityLines,
  omittedLines,
  profileLines,
  scopeLines,
  severityLine,
} from './audit-markdown.js'

export function toAuditText(report, { omitted } = {}) {
  const title = report.api.title
  const lines = [`${t('audit.title')}${title ? ` — ${title}` : ''}`]
  lines.push(
    [
      report.grade ? t('audit.gradeOf', { grade: report.grade }) : t('audit.ungraded'),
      report.score === null ? null : t('audit.score', { score: report.score }),
      report.api.version && t('audit.api.version', { version: report.api.version }),
      report.openapi && `OpenAPI ${report.openapi}`,
    ]
      .filter(Boolean)
      .join(' · '),
    '',
    ...identityLines(report),
    ...scopeLines(report),
    ...profileLines(report),
    severityLine(report.counts) || t('audit.noFinding'),
    ...omittedLines(omitted),
    '',
  )

  for (const category of report.categories) {
    const counts = severityLine(category.counts)
    lines.push(
      `  ${t('audit.scoreOf', { category: t(`audit.category.${category.id}`), score: category.score })}${counts ? ` — ${counts}` : ''}`,
    )
  }

  if (!report.counts.total) {
    lines.push('', `${t('audit.empty.title')} ${t('audit.empty.hint')}`)
    return `${lines.join('\n')}\n`
  }

  for (const category of report.categories) {
    if (!category.findings.length) continue
    lines.push('', `${t(`audit.category.${category.id}`)} — ${category.score} %`)
    for (const group of byRule(category.findings)) {
      const [first] = group
      lines.push(
        '',
        `  ${t(`audit.severity.${first.severity}`)} · ${t(`audit.rule.${first.ruleId}.label`)} (${group.length}) [${first.ruleId}]`,
        `    ${t('audit.why')}: ${t(`audit.rule.${first.ruleId}.why`, first.params)}`,
        `    ${t('audit.howToFix')} ${t(`audit.rule.${first.ruleId}.fix`, first.params)}`,
      )
      for (const finding of group) lines.push(...occurrenceLines(finding))
    }
  }
  return `${lines.join('\n')}\n`
}

function placeOf({ file, line, column }) {
  return `${file}:${line}:${column}`
}

// Relies on the engine's sort: within a category, a rule's findings are contiguous.
function byRule(findings) {
  const groups = []
  for (const finding of findings) {
    const last = groups.at(-1)
    if (last?.[0].ruleId === finding.ruleId) last.push(finding)
    else groups.push([finding])
  }
  return groups
}

function occurrenceLines(finding) {
  const where = [
    finding.position && placeOf(finding.position),
    finding.location,
    finding.hidden ? `(${t('audit.hidden')})` : null,
    finding.dataPath,
  ]
    .filter(Boolean)
    .join(' · ')
  return [
    `    - ${t(`audit.rule.${finding.ruleId}.message`, finding.params)}`,
    ...(where ? [`      ${where}`] : []),
  ]
}

export function toAuditRuleText(rule) {
  const lines = [
    `${rule.id} — ${t(`audit.category.${rule.category}`)} · ${t(`audit.severity.${rule.severity}`)}`,
    t(`audit.rule.${rule.id}.label`),
    '',
    `${t('audit.why')}: ${t(`audit.rule.${rule.id}.why`)}`,
    `${t('audit.howToFix')} ${t(`audit.rule.${rule.id}.fix`)}`,
  ]
  return `${lines.join('\n')}\n`
}
