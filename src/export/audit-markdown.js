import { t } from '../i18n/index.js'

export function toAuditMarkdown(report, { at = new Date(), omitted } = {}) {
  const title = report.api.title
  const lines = [`# ${t('audit.title')}${title ? ` — ${title}` : ''}`, '']

  const grade = [
    report.grade ? `**${t('audit.gradeOf', { grade: report.grade })}**` : t('audit.ungraded'),
    report.score === null ? null : t('audit.score', { score: report.score }),
  ]
    .filter(Boolean)
    .join(' — ')
  lines.push(
    [
      grade,
      report.api.version && t('audit.api.version', { version: report.api.version }),
      report.openapi && `OpenAPI ${report.openapi}`,
    ]
      .filter(Boolean)
      .join(' · '),
    t('audit.generatedAt', { timestamp: formatTimestamp(at) }),
    '',
  )

  lines.push(...identityLines(report), ...scopeLines(report), ...profileLines(report))

  const counts = severityLine(report.counts)
  lines.push(counts || t('audit.noFinding'), '')
  const unlisted = omittedLines(omitted)
  if (unlisted.length) lines.push(...unlisted, '')

  for (const category of report.categories) {
    const scored = t('audit.scoreOf', {
      category: t(`audit.category.${category.id}`),
      score: category.score,
    })
    const categoryCounts = severityLine(category.counts)
    lines.push(`- ${scored}${categoryCounts ? ` — ${categoryCounts}` : ''}`)
  }

  if (!report.counts.total) {
    lines.push('', `> ${t('audit.empty.title')} ${t('audit.empty.hint')}`)
    return `${lines.join('\n')}\n`
  }

  for (const category of report.categories) {
    if (!category.findings.length) continue
    const heading = [
      `${t(`audit.category.${category.id}`)} — ${category.score} %`,
      severityLine(category.counts),
    ]
      .filter(Boolean)
      .join(' · ')
    lines.push('', `## ${heading}`, '')
    for (const finding of category.findings) lines.push(...findingLines(finding))
  }

  return `${lines.join('\n')}\n`
}

function formatTimestamp(at) {
  const pad = (n) => String(n).padStart(2, '0')
  const date = [at.getFullYear(), pad(at.getMonth() + 1), pad(at.getDate())].join('-')
  const time = [at.getHours(), at.getMinutes(), at.getSeconds()].map(pad).join(':')
  return `${date} ${time}`
}

export function identityLines({ api }) {
  const contact = [api.contact?.name, api.contact?.email, api.contact?.url].filter(Boolean)
  const license = [api.license?.name || api.license?.identifier, api.license?.url].filter(Boolean)
  const parts = [
    contact.length ? `${t('audit.api.contact')}: ${contact.join(' · ')}` : null,
    license.length ? `${t('audit.api.license')}: ${license.join(' · ')}` : null,
  ].filter(Boolean)
  return parts.length ? [parts.join(' — '), ''] : []
}

export function scopeLines({ scope }) {
  const stats = ['operations', 'groups', 'webhooks', 'securitySchemes', 'schemas']
    .filter((key) => scope[key] != null)
    .map((key) => `${t(`welcome.${key}`)}: ${scope[key]}`)
  return stats.length ? [stats.join(' · '), ''] : []
}

export function profileLines({ profile }) {
  return profile?.custom ? [`${t('audit.profile.custom')} — ${profileDetail(profile)}`, ''] : []
}

export function profileDetail(profile) {
  return t('audit.profile.detail', {
    rules: Object.keys(profile.rules).length,
    overrides: profile.overrides,
  })
}

export function omittedLines({ lessSevere = 0, known = 0 } = {}) {
  return [
    lessSevere ? t('audit.omitted.lessSevere', { n: lessSevere }) : null,
    known ? t('audit.omitted.known', { n: known }) : null,
  ].filter(Boolean)
}

export function severityLine(counts) {
  return ['error', 'warning', 'info']
    .filter((severity) => counts[severity])
    .map((severity) => t(`audit.count.${severity}`, { n: counts[severity] }))
    .join(' · ')
}

function findingLines(finding) {
  const item = [
    `- **${t(`audit.severity.${finding.severity}`)}** — ${t(`audit.rule.${finding.ruleId}.message`, finding.params)}`,
  ]
  const where = []
  if (finding.position) {
    const { file, line, column } = finding.position
    where.push(`\`${file}:${line}:${column}\``)
  }
  if (finding.location) where.push(`\`${finding.location}\``)
  if (finding.hidden) where.push(`(${t('audit.hidden')})`)
  if (finding.dataPath) where.push(`\`${finding.dataPath}\``)
  if (where.length) item.push(`  ${where.join(' · ')}`)
  item.push(`  *${t('audit.why')}*: ${t(`audit.rule.${finding.ruleId}.why`, finding.params)}`)
  item.push(`  *${t('audit.howToFix')}* ${t(`audit.rule.${finding.ruleId}.fix`, finding.params)}`)
  return item
}
