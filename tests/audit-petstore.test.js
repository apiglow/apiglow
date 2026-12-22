import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { auditSchema } from '../src/audit/engine.js'
import { loadInlineApiModel } from '../src/openapi/loader.js'

const PETSTORE = new URL('../demo/schemas/petstore.json', import.meta.url)

describe('audit report on the demo petstore', () => {
  it('matches the recorded report', async () => {
    const input = await loadInlineApiModel(JSON.parse(readFileSync(PETSTORE, 'utf8')))
    expect(format(auditSchema(input))).toMatchSnapshot()
  })
})

function format(report) {
  const lines = [
    `OpenAPI ${report.openapi} — grade ${report.grade} (${report.score}/100)`,
    `error ${report.counts.error} · warning ${report.counts.warning} · info ${report.counts.info}`,
  ]
  for (const category of report.categories) {
    lines.push('', `## ${category.id} — ${category.score} % over ${category.checks} checks`)
    if (!category.findings.length) lines.push('  (no finding)')
    for (const finding of category.findings) {
      const callback = finding.dataPath.includes('/callbacks/') ? ` (${finding.location})` : ''
      const target = `${finding.opRef ?? (finding.hidden ? '(hidden)' : finding.dataPath)}${callback}`
      const params = Object.keys(finding.params).length ? ` ${JSON.stringify(finding.params)}` : ''
      lines.push(`  ${finding.severity} ${finding.ruleId} — ${target}${params}`)
    }
  }
  return lines.join('\n')
}
