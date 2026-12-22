import { decodeScenarioFile, encodeScenarioFile } from '../scenarios/model.js'
import { fromBase64Url, toBase64Url } from './share.js'

export const SHARE_URL_MAX = 8000

export function encodeScenarioLink(scenario) {
  return toBase64Url(JSON.stringify(encodeScenarioFile(scenario)))
}

export function decodeScenarioLink(encoded) {
  let payload
  try {
    payload = JSON.parse(fromBase64Url(String(encoded ?? '')))
  } catch {
    return { scenario: null, errors: [{ code: 'link-invalid' }] }
  }
  return decodeScenarioFile(payload, { source: 'local' })
}
