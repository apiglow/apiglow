export const AMBIGUOUS = 'ambiguous'

export function nameStyle(name) {
  if (typeof name !== 'string' || !name) return null
  if (/^[a-z][a-z0-9]*$/.test(name)) return AMBIGUOUS
  if (/^[a-z][a-z0-9]*(_[a-z0-9]+)+$/.test(name)) return 'snake_case'
  if (/^[A-Z][A-Z0-9]*(_[A-Z0-9]+)+$/.test(name)) return 'SCREAMING_SNAKE_CASE'
  if (/^[a-z][a-z0-9]*(-[a-z0-9]+)+$/.test(name)) return 'kebab-case'
  if (/^[a-z][a-zA-Z0-9]*$/.test(name)) return 'camelCase'
  if (/^[A-Z][a-zA-Z0-9]*$/.test(name)) return 'PascalCase'
  return null
}

const MIN_POPULATION = 4

export function dominantStyle(styles) {
  const counts = new Map()
  for (const style of styles) {
    if (!style || style === AMBIGUOUS) continue
    counts.set(style, (counts.get(style) ?? 0) + 1)
  }
  const total = [...counts.values()].reduce((sum, count) => sum + count, 0)
  if (total < MIN_POPULATION) return null
  // Sorted so that a tie does not depend on the order the operations are walked in.
  let best = null
  for (const [style, count] of [...counts].sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (!best || count > best.count) best = { style, count }
  }
  return best.style
}

export function checkNaming(check, entries) {
  const targets = new Map()
  for (const { name, target } of entries) if (!targets.has(name)) targets.set(name, target)
  const styles = new Map([...targets.keys()].map((name) => [name, nameStyle(name)]))
  const dominant = dominantStyle(styles.values())
  if (!dominant) return
  for (const [name, target] of targets) {
    const style = styles.get(name)
    if (!style || style === AMBIGUOUS) continue
    check(style === dominant, { ...target, params: { name, style, dominant } })
  }
}
