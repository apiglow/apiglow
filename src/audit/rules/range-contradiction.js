import { numericBounds } from '../value-check.js'

const PAIRS = [
  ['minLength', 'maxLength'],
  ['minItems', 'maxItems'],
  ['minProperties', 'maxProperties'],
  ['minContains', 'maxContains'],
]
const COUNTS = PAIRS.flat()

export const rangeContradiction = {
  id: 'range-contradiction',
  category: 'correctness',
  severity: 'error',
  run(ctx, check) {
    for (const { schema, dataPath, op, location } of ctx.schemas) {
      const report = (keyword, ...bounds) =>
        check(false, {
          op,
          location,
          dataPath: `${dataPath}/${keyword}`,
          params: { bounds: bounds.map((key) => `${key}: ${schema[key]}`).join(', ') },
        })
      const numeric = numericContradiction(schema)
      if (numeric) report(numeric.at, ...numeric.keys)
      for (const [low, high] of PAIRS) {
        if (isNumber(schema[low]) && isNumber(schema[high]) && schema[low] > schema[high]) {
          report(low, low, high)
        }
      }
      for (const keyword of COUNTS) {
        if (isNumber(schema[keyword]) && schema[keyword] < 0) report(keyword, keyword)
      }
      if (isNumber(schema.multipleOf) && schema.multipleOf <= 0) report('multipleOf', 'multipleOf')
    }
  },
}

function numericContradiction(schema) {
  const bounds = numericBounds(schema)
  const side = (inclusive, exclusive) =>
    [inclusive, exclusive]
      .filter((keyword) => isNumber(bounds[keyword]))
      .map((keyword) => ({
        value: bounds[keyword],
        exclusive: keyword === exclusive,
        keys: keyword === exclusive && schema[keyword] === true ? [inclusive, keyword] : [keyword],
      }))
  const lower = side('minimum', 'exclusiveMinimum')
  const upper = side('maximum', 'exclusiveMaximum')
  for (const low of lower) {
    for (const high of upper) {
      const empty =
        low.value > high.value || (low.value === high.value && (low.exclusive || high.exclusive))
      if (empty) return { at: low.keys[0], keys: [...low.keys, ...high.keys] }
    }
  }
  return null
}

const isNumber = (value) => typeof value === 'number' && Number.isFinite(value)
