export function hasText(value) {
  return typeof value === 'string' && Boolean(value.trim())
}

export function isSubstantive(value, { name } = {}) {
  if (!hasText(value)) return false
  const text = normalize(value)
  if (!text || PLACEHOLDERS.has(text) || text.startsWith('lorem ipsum')) return false
  if (name && withoutArticle(text) === normalize(humanize(name))) return false
  return true
}

export function normalize(value) {
  return String(value)
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

function humanize(name) {
  return String(name)
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/[_\-.]+/g, ' ')
}

const ARTICLE = /^(the|a|an|le|la|les|l|un|une|des) /

function withoutArticle(text) {
  return text.replace(ARTICLE, '')
}

const PLACEHOLDERS = new Set([
  'todo',
  'to do',
  'tbd',
  'tba',
  'fixme',
  'xxx',
  'wip',
  'n a',
  'na',
  'none',
  'null',
  'undefined',
  'nil',
  'test',
  'placeholder',
  'description',
  'desc',
  'summary',
  'title',
  'string',
  'number',
  'integer',
  'boolean',
  'object',
  'array',
  'a faire',
  'a completer',
  'a definir',
  'a venir',
  'a remplir',
  'aucune',
  'aucun',
  'vide',
])

const SHOWN = 3

export function abbreviate(values) {
  const shown = values.slice(0, SHOWN).join(', ')
  return values.length > SHOWN ? `${shown} (+${values.length - SHOWN})` : shown
}
