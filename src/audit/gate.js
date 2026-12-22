import { GRADES, LOWEST_GRADE, SEVERITIES } from './constants.js'

export const FAIL_ON = [...SEVERITIES, 'none']
export const GRADE_ORDER = [...GRADES.map(([grade]) => grade), LOWEST_GRADE]

export function gateResults(report, { findings, failOn = 'error', minGrade, minScore }) {
  const results = []
  if (failOn !== 'none') {
    const count = atOrAbove(findings, failOn).length
    results.push({ gate: 'fail-on', threshold: failOn, actual: count, passed: count === 0 })
  }
  if (minGrade) {
    const actual = report.grade
    const passed = !actual || GRADE_ORDER.indexOf(actual) <= GRADE_ORDER.indexOf(minGrade)
    results.push({ gate: 'min-grade', threshold: minGrade, actual, passed })
  }
  if (minScore !== undefined) {
    const actual = report.score
    results.push({
      gate: 'min-score',
      threshold: minScore,
      actual,
      passed: actual === null || actual >= minScore,
    })
  }
  return results
}

export function atOrAbove(findings, severity) {
  const rank = SEVERITIES.indexOf(severity)
  return findings.filter((finding) => SEVERITIES.indexOf(finding.severity) <= rank)
}
