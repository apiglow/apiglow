import { bodyKind, mediaEssence } from '../openapi/body-kind.js'

export function isStructuredMedia(mediaType) {
  const essence = mediaEssence(mediaType)
  if (!essence || essence.includes('*')) return false
  if (STRUCTURED_TEXT.has(essence) || essence.endsWith('+xml') || essence.endsWith('+yaml'))
    return true
  return ['json', 'multipart', 'urlencoded'].includes(bodyKind({ mediaType: essence }))
}

const STRUCTURED_TEXT = new Set([
  'application/xml',
  'text/xml',
  'application/yaml',
  'text/yaml',
  'application/x-yaml',
])

export function isSelfDescribingMedia(mediaType) {
  const essence = mediaEssence(mediaType)
  return Boolean(essence) && !essence.includes('*') && !isStructuredMedia(essence)
}
