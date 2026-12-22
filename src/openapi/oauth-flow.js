import {
  buildAuthorizationUrl,
  clientCredentialsBody,
  codeExchangeBody,
  parseCallbackParams,
  parseTokenResponse,
  pkceChallenge,
  randomToken,
  stripCallbackParams,
} from './oauth.js'
import { parseHash } from '../router.js'
import { isBlockedAsMixedContent } from './mixed-content.js'
import { OAUTH_PENDING_KEY as PENDING_KEY } from '../storage/maintenance.js'

function redirectUri() {
  return `${window.location.origin}${window.location.pathname}${window.location.search}`
}

export class OAuthError extends Error {
  constructor(code, detail = '') {
    super(detail || code)
    this.code = code
    this.detail = detail
  }
}

async function postToken(tokenUrl, body) {
  let response
  try {
    response = await fetch(tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body,
    })
  } catch {
    throw new OAuthError(isBlockedAsMixedContent(tokenUrl) ? 'mixed-content' : 'network')
  }
  let data = null
  try {
    data = await response.json()
  } catch {
    // Not JSON: handled below as an invalid response.
  }
  if (!response.ok)
    throw new OAuthError(
      'token',
      data?.error_description ?? data?.error ?? `HTTP ${response.status}`,
    )
  const parsed = parseTokenResponse(data)
  if (parsed.error) throw new OAuthError('token', parsed.error)
  return parsed.accessToken
}

export async function beginAuthorizationLogin({ flow, schemeName, clientId, scopes, envId }) {
  const state = randomToken(16)
  const codeVerifier = randomToken(48)
  const uri = redirectUri()
  const url = buildAuthorizationUrl(flow, {
    clientId,
    redirectUri: uri,
    state,
    codeChallenge: await pkceChallenge(codeVerifier),
    scopes,
  })
  // After the URL is built: an invalid authorizationUrl throws, and must not leave a pending
  // login behind.
  sessionStorage.setItem(
    PENDING_KEY,
    JSON.stringify({
      state,
      codeVerifier,
      clientId,
      envId,
      schemeName,
      tokenUrl: flow.tokenUrl,
      redirectUri: uri,
      returnHash: window.location.hash,
      specId: parseHash(window.location.hash).specId,
    }),
  )
  window.location.assign(url)
}

export function fetchClientCredentialsToken({ flow, clientId, clientSecret, scopes }) {
  return postToken(flow.tokenUrl, clientCredentialsBody({ clientId, clientSecret, scopes }))
}

export function pendingOAuthSpecId() {
  try {
    return JSON.parse(sessionStorage.getItem(PENDING_KEY))?.specId ?? null
  } catch {
    return null
  }
}

export async function resumeAuthorizationLogin() {
  const rawPending = sessionStorage.getItem(PENDING_KEY)
  if (!rawPending) return null
  let pending
  try {
    pending = JSON.parse(rawPending)
  } catch {
    sessionStorage.removeItem(PENDING_KEY)
    return null
  }
  const callback = parseCallbackParams(window.location.search)
  if (!callback) {
    sessionStorage.removeItem(PENDING_KEY)
    return null
  }
  sessionStorage.removeItem(PENDING_KEY)
  window.history.replaceState(
    null,
    '',
    `${window.location.pathname}${stripCallbackParams(window.location.search)}${window.location.hash}`,
  )
  const base = {
    schemeName: pending.schemeName,
    envId: pending.envId,
    returnHash: pending.returnHash,
  }
  if (callback.state !== pending.state) return { ...base, error: new OAuthError('state') }
  if (callback.error)
    return { ...base, error: new OAuthError('denied', callback.errorDescription ?? callback.error) }
  try {
    const token = await postToken(
      pending.tokenUrl,
      codeExchangeBody({
        code: callback.code,
        codeVerifier: pending.codeVerifier,
        clientId: pending.clientId,
        redirectUri: pending.redirectUri,
      }),
    )
    return { ...base, token }
  } catch (error) {
    return { ...base, error }
  }
}
