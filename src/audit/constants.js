export const CATEGORIES = [
  'correctness',
  'security',
  'completeness',
  'deprecation',
  'consistency',
  'readiness',
  'agent',
]

export const SEVERITIES = ['error', 'warning', 'info']

export const SEVERITY_WEIGHT = { error: 3, warning: 2, info: 1 }

export function shareCredit(failing, of) {
  return of > 0 ? 1 - Math.sqrt(Math.min(failing, of) / of) : 1
}

export const GRADES = [
  ['A', 90],
  ['B', 80],
  ['C', 65],
  ['D', 50],
]
export const LOWEST_GRADE = 'F'

export function gradeFor(score) {
  for (const [grade, threshold] of GRADES) if (score >= threshold) return grade
  return LOWEST_GRADE
}
