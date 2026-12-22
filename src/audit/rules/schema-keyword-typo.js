import { placeOf } from '../locate.js'
import { pointer } from '../pointer.js'
import { lastToken } from '../ref-pointer.js'
import { SCHEMA_KEYWORDS } from '../schema-keywords.js'

const BY_LOWER = new Map([...SCHEMA_KEYWORDS].map((keyword) => [keyword.toLowerCase(), keyword]))

export const schemaKeywordTypo = {
  id: 'schema-keyword-typo',
  category: 'correctness',
  severity: 'warning',
  run(ctx, check) {
    for (const { type, node, dataPath } of ctx.objects) {
      if (type !== 'Schema') continue
      const report = (key, written, suggestion) => {
        const at = `${dataPath}${pointer(key)}`
        check(false, {
          ...placeOf(ctx.operations, at),
          dataPath: at,
          params: { written, suggestion },
        })
      }
      for (const key of Object.keys(node)) {
        if (SCHEMA_KEYWORDS.has(key) || key.startsWith('x-')) continue
        const suggestion = nearestKeyword(key)
        if (suggestion) report(key, key, suggestion)
      }
      if (typeof node.required === 'boolean') {
        const name = propertyName(dataPath)
        report(
          'required',
          `required: ${node.required}`,
          `required: [${JSON.stringify(name ?? '…')}]`,
        )
      }
    }
  },
}

function nearestKeyword(key) {
  const sameLetters = BY_LOWER.get(key.toLowerCase())
  if (sameLetters) return sameLetters
  if (key.length < 5) return null
  for (const keyword of SCHEMA_KEYWORDS) {
    if (keyword.length >= 5 && oneEditAway(key, keyword)) return keyword
  }
  return null
}

function oneEditAway(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false
  if (a.length === b.length) {
    const diff = [...a].flatMap((char, i) => (char === b[i] ? [] : [i]))
    if (diff.length === 1) return true
    return (
      diff.length === 2 &&
      diff[1] === diff[0] + 1 &&
      a[diff[0]] === b[diff[1]] &&
      a[diff[1]] === b[diff[0]]
    )
  }
  const [short, long] = a.length < b.length ? [a, b] : [b, a]
  let i = 0
  while (i < short.length && short[i] === long[i]) i++
  return short.slice(i) === long.slice(i + 1)
}

function propertyName(dataPath) {
  if (dataPath.split('/').at(-2) !== 'properties') return null
  return lastToken(dataPath)
}
