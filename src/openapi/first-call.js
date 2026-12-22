import { paramPrefill } from './prefill.js'

function cost(op) {
  const required = op.parameters.filter((p) => p.required)
  const toType = required.filter((p) => paramPrefill(p) === undefined)
  return [toType.length, required.length]
}

export function pickFirstCallOperation(model) {
  const candidates = (model?.operations ?? []).filter(
    (op) => op.method === 'get' && !op.requestBody && !op.deprecated,
  )
  let best = null
  let bestCost = null
  for (const op of candidates) {
    const current = cost(op)
    if (
      !best ||
      current[0] < bestCost[0] ||
      (current[0] === bestCost[0] && current[1] < bestCost[1])
    ) {
      best = op
      bestCost = current
    }
  }
  return best
}
