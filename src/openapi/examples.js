// The value is the URL of the example, not the example: never fetch it, show it as a payload or
// pre-fill with it.
export function isExternalExample(example) {
  return example?.kind === 'external'
}

export function isSerializedExample(example) {
  if (!example) return false
  if (example.kind) return example.kind === 'serialized'
  return typeof example.value === 'string'
}

export function exampleText(example) {
  if (!example || example.value === undefined || isExternalExample(example)) return null
  if (isSerializedExample(example)) return { text: String(example.value), json: false }
  return { text: JSON.stringify(example.value, null, 2), json: true }
}

export function displayableExample(examples) {
  return examples?.find((example) => exampleText(example) !== null) ?? null
}
