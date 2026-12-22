import { deprecableElements, isDeprecated } from '../deprecated.js'
import { headerExamples } from '../deprecation-headers.js'
import { hasText } from '../text.js'
import { isObject } from '../value-check.js'

// Bounded by letter lookarounds, not `\b`, which takes `é` and `à` for word breaks.
const HINT_RE =
  /(?<![\p{L}\p{N}])(use|instead|replaced|replacement|superseded|successor|migrat\p{L}*|sunset|prefer|in favou?r of|utilisez|utiliser|remplacée?s?|remplaçant|successeur|migrer|préférez|privilégiez|au profit|à la place)(?![\p{L}\p{N}])/iu
const DATE_RE = /\b\d{4}-\d{2}-\d{2}\b/

const SUNSET_FIELDS = ['sunset', 'x-sunset']

const DATE_HEADERS = new Set(['sunset', 'deprecation'])
const LINK_RELATION_RE = /\b(successor-version|latest-version|deprecation|sunset)\b/i

export const deprecationReplacement = {
  id: 'deprecation-replacement',
  category: 'deprecation',
  severity: 'warning',
  run(ctx, check) {
    for (const { node, target } of deprecableElements(ctx)) {
      if (!isDeprecated(node)) continue
      const prose = [node.description, node.summary].filter(hasText).join(' ')
      const dated = SUNSET_FIELDS.some((field) => node[field] !== undefined)
      const announced = node === target.op?.op && answersOnTheWire(node)
      check(dated || announced || HINT_RE.test(prose) || DATE_RE.test(prose), target)
    }
  },
}

function answersOnTheWire(operation) {
  const responses = isObject(operation.responses) ? operation.responses : {}
  for (const response of Object.values(responses)) {
    if (!isObject(response) || !isObject(response.headers)) continue
    for (const [name, header] of Object.entries(response.headers)) {
      const key = name.toLowerCase()
      if (DATE_HEADERS.has(key)) return true
      if (key !== 'link' || !isObject(header)) continue
      const texts = [header.description, ...headerExamples(header)]
      if (texts.some((text) => typeof text === 'string' && LINK_RELATION_RE.test(text))) {
        return true
      }
    }
  }
  return false
}
