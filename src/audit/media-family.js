import { mediaEssence } from '../openapi/body-kind.js'
import { lastToken } from './ref-pointer.js'

export function mediaTypeAt(dataPath) {
  if (dataPath.split('/').at(-2) !== 'content') return null
  return mediaEssence(lastToken(dataPath))
}

export function isFormMedia(essence) {
  return essence === 'application/x-www-form-urlencoded' || essence.startsWith('multipart/')
}

export function isRequestBodyMedia(dataPath) {
  return (
    /\/requestBody\/content\/[^/]+$/.test(dataPath) ||
    /^\/components\/requestBodies\/[^/]+\/content\/[^/]+$/.test(dataPath)
  )
}
