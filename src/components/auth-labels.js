import { t } from '../i18n/index.js'
import { platformLimits } from '../openapi/auth.js'

const AUTH_TYPE_LABEL = {
  'http:bearer': 'auth.type.bearer',
  'http:basic': 'auth.type.basic',
  apiKey: 'auth.type.apiKey',
  oauth2: 'auth.type.oauth2',
  openIdConnect: 'auth.type.openIdConnect',
  mutualTLS: 'auth.type.mutualTLS',
}

const FLOW_LABEL = {
  authorizationCode: 'oauth.flow.authorizationCode',
  clientCredentials: 'oauth.flow.clientCredentials',
  implicit: 'oauth.flow.implicit',
  password: 'oauth.flow.password',
  deviceAuthorization: 'oauth.flow.deviceAuthorization',
}

const LIMIT_NOTE = {
  mutualTLS: 'auth.mutualTlsNote',
  deviceAuthorization: 'auth.deviceFlowNote',
}

const CREDENTIAL_LABEL = {
  token: 'auth.field.token',
  apiKey: 'auth.field.apiKey',
  username: 'auth.field.username',
  password: 'auth.field.password',
  credential: 'auth.field.credential',
}

export function platformNotes(scheme) {
  return platformLimits(scheme).map((limit) => t(LIMIT_NOTE[limit]))
}

export function credentialLabel(kind) {
  return t(CREDENTIAL_LABEL[kind] ?? CREDENTIAL_LABEL.credential)
}

export function flowLabel(key) {
  return FLOW_LABEL[key] ? t(FLOW_LABEL[key]) : String(key)
}

export function schemeTypeLabel(scheme) {
  const key = AUTH_TYPE_LABEL[scheme.type === 'http' ? `http:${scheme.scheme}` : scheme.type]
  return key ? t(key) : `${scheme.type}${scheme.scheme ? ` ${scheme.scheme}` : ''}`
}

export function schemeLocation(scheme) {
  if (scheme.type === 'apiKey') {
    const byIn = { query: 'auth.queryLoc', cookie: 'auth.cookieLoc' }
    return t(byIn[scheme.in] ?? 'auth.headerLoc', { name: scheme.paramName ?? '' })
  }
  if (scheme.type === 'mutualTLS') return ''
  return t('auth.headerLoc', { name: 'Authorization' })
}
