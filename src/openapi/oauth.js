const DRIVABLE = {
  authorizationCode: (flow) => Boolean(flow.authorizationUrl && flow.tokenUrl),
  clientCredentials: (flow) => Boolean(flow.tokenUrl),
}

export function drivableFlows(scheme) {
  if (scheme?.type !== 'oauth2') return []
  return (scheme.flows ?? []).filter((flow) => DRIVABLE[flow.key]?.(flow))
}

export function oauthSuggestedVariables(scheme) {
  const flows = drivableFlows(scheme)
  if (!flows.length) return []
  const names = [`auth.${scheme.name}.clientId`]
  if (flows.some((f) => f.key === 'clientCredentials'))
    names.push(`auth.${scheme.name}.clientSecret`)
  return names
}

function base64url(bytes) {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
}

export function randomToken(bytes = 32) {
  return base64url(crypto.getRandomValues(new Uint8Array(bytes)))
}

export async function pkceChallenge(verifier) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  return base64url(new Uint8Array(digest))
}

export function buildAuthorizationUrl(
  flow,
  { clientId, redirectUri, state, codeChallenge, scopes = [] },
) {
  const url = new URL(flow.authorizationUrl)
  url.searchParams.set('response_type', 'code')
  url.searchParams.set('client_id', clientId)
  url.searchParams.set('redirect_uri', redirectUri)
  url.searchParams.set('state', state)
  url.searchParams.set('code_challenge', codeChallenge)
  url.searchParams.set('code_challenge_method', 'S256')
  if (scopes.length) url.searchParams.set('scope', scopes.join(' '))
  return url.href
}

export function codeExchangeBody({ code, codeVerifier, clientId, redirectUri }) {
  return new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    redirect_uri: redirectUri,
    client_id: clientId,
    code_verifier: codeVerifier,
  }).toString()
}

export function clientCredentialsBody({ clientId, clientSecret, scopes = [] }) {
  const params = new URLSearchParams({
    grant_type: 'client_credentials',
    client_id: clientId,
    client_secret: clientSecret,
  })
  if (scopes.length) params.set('scope', scopes.join(' '))
  return params.toString()
}

export function parseCallbackParams(search) {
  const params = new URLSearchParams(search)
  if (!params.has('code') && !params.has('error')) return null
  return {
    code: params.get('code'),
    state: params.get('state'),
    error: params.get('error'),
    errorDescription: params.get('error_description'),
  }
}

export function stripCallbackParams(search) {
  const params = new URLSearchParams(search)
  for (const name of ['code', 'state', 'error', 'error_description', 'error_uri', 'iss'])
    params.delete(name)
  const rest = params.toString()
  return rest ? `?${rest}` : ''
}

export function parseTokenResponse(data) {
  if (
    !data ||
    typeof data !== 'object' ||
    typeof data.access_token !== 'string' ||
    !data.access_token
  ) {
    return { error: typeof data?.error === 'string' ? data.error : 'invalid_response' }
  }
  return { accessToken: data.access_token }
}

export function requiredScopes(model, op, schemeName) {
  const requirements = op.security ?? model.security ?? []
  const out = []
  for (const requirement of requirements) {
    for (const scope of requirement[schemeName] ?? []) {
      if (!out.includes(scope)) out.push(scope)
    }
  }
  return out
}
