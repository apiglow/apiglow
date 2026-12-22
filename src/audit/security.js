import { securityRequirements } from '../openapi/auth.js'
import { listOf } from '../openapi/model.js'
import { serverUrl } from '../openapi/servers.js'

export function effectiveSecurity(ctx, entry) {
  return securityRequirements(entry.op.security, ctx.document.security)
}

export function schemeNamed(ctx, name) {
  const scheme = ctx.document.components?.securitySchemes?.[name]
  return scheme && typeof scheme === 'object' ? scheme : null
}

export function operationServerUrls(ctx, entry) {
  const servers = [entry.op.servers, entry.pathItem.servers, ctx.document.servers].find(
    (list) => Array.isArray(list) && list.length,
  )
  return listOf(servers)
    .filter((server) => server && typeof server.url === 'string')
    .map((server) => serverDefaultUrl(ctx, server))
}

const ABSOLUTE = /^[a-z][a-z\d+.-]*:/i

export function serverDefaultUrl(ctx, server) {
  const variables = Object.entries(server.variables ?? {}).map(([name, variable]) => ({
    name,
    default: variable?.default,
  }))
  return documentUrl(ctx, serverUrl({ url: server.url, variables }))
}

export function documentUrl(ctx, url) {
  const base = ctx.model.linkBase
  if (!base || ABSOLUTE.test(url)) return url
  try {
    return new URL(url, base).href
  } catch {
    return url
  }
}
