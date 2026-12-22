import { coerceDeep } from './coerce.js'
import { isMultiValue, isObjectValue } from './params.js'

export function paramPrefill(param) {
  if (!param?.required) return undefined
  if (isMultiValue(param) || isObjectValue(param)) return undefined
  const declared = param.examples?.length ? param.examples[0].value : param.schema?.default
  if (declared === undefined) return undefined
  const value = coerceDeep(declared, param.schema)
  if (value === null || typeof value === 'object') return undefined
  return String(value)
}

export function prefilledValues(op, location) {
  const out = {}
  for (const param of op?.parameters ?? []) {
    if (param.in !== location) continue
    const value = paramPrefill(param)
    if (value !== undefined) out[param.name] = value
  }
  return out
}
