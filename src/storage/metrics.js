function ofSpec(entries, specId) {
  return (entries ?? []).filter((entry) => specId == null || entry.specId === specId)
}

export function recentCalls(entries, opId, { specId = null, limit = 5 } = {}) {
  if (!opId) return []
  return ofSpec(entries, specId)
    .filter((entry) => entry.opId === opId)
    .slice(0, limit)
}

export function topOperations(entries, { specId = null, limit = 5 } = {}) {
  const byOp = new Map()
  for (const entry of ofSpec(entries, specId)) {
    if (!entry.opId) continue
    const seen = byOp.get(entry.opId)
    if (seen) {
      seen.count += 1
      seen.lastAt = Math.max(seen.lastAt, entry.timestamp ?? 0)
    } else {
      byOp.set(entry.opId, { opId: entry.opId, count: 1, lastAt: entry.timestamp ?? 0 })
    }
  }
  return [...byOp.values()].sort((a, b) => b.count - a.count || b.lastAt - a.lastAt).slice(0, limit)
}
