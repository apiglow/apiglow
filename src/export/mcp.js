import { slugify } from '../openapi/model.js'

export const MCP_BRIDGES = [
  {
    id: 'openapi-mcp-server',
    package: '@ivotoby/openapi-mcp-server',
    docs: 'https://github.com/ivo-toby/mcp-openapi-server',
    supportsOverlays: false,
    build: ({ specUrl, baseUrl, headers }) => ({
      command: 'npx',
      args: ['-y', '@ivotoby/openapi-mcp-server'],
      env: prune({
        OPENAPI_SPEC_PATH: specUrl,
        API_BASE_URL: baseUrl,
        API_HEADERS: headers.map((h) => `${h.name}:${h.value}`).join(',') || undefined,
      }),
    }),
  },
  {
    id: 'api-to-mcp',
    package: '@tyk-technologies/api-to-mcp',
    docs: 'https://github.com/TykTechnologies/api-to-mcp',
    supportsOverlays: true,
    build: ({ specUrl, baseUrl, headers, overlayUrls }) => ({
      command: 'npx',
      args: [
        '-y',
        '@tyk-technologies/api-to-mcp@latest',
        '--spec',
        specUrl,
        ...(baseUrl ? ['--targetUrl', baseUrl] : []),
        ...(overlayUrls.length ? ['--overlays', overlayUrls.join(',')] : []),
        ...(headers.length
          ? ['--headers', JSON.stringify(Object.fromEntries(headers.map((h) => [h.name, h.value])))]
          : []),
      ],
    }),
  },
]

const DEFAULT_BRIDGE_ID = MCP_BRIDGES[0].id

function prune(obj) {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined && v !== ''))
}

function credentialHeader(scheme) {
  if (scheme.type === 'http') {
    if (scheme.scheme === 'basic')
      return { name: 'Authorization', value: 'Basic BASE64_CREDENTIALS' }
    if (scheme.scheme === 'bearer') return { name: 'Authorization', value: 'Bearer YOUR_TOKEN' }
    if (!scheme.scheme) return null
    const label = scheme.scheme.charAt(0).toUpperCase() + scheme.scheme.slice(1)
    return { name: 'Authorization', value: `${label} YOUR_CREDENTIALS` }
  }
  if (scheme.type === 'apiKey' && scheme.in === 'header' && scheme.paramName) {
    return { name: scheme.paramName, value: 'YOUR_API_KEY' }
  }
  if (scheme.type === 'oauth2' || scheme.type === 'openIdConnect') {
    return { name: 'Authorization', value: 'Bearer YOUR_ACCESS_TOKEN' }
  }
  return null
}

function authHeaders(schemes) {
  const headers = []
  const unsupported = []
  for (const scheme of schemes) {
    if (scheme.deprecated) continue
    const header = credentialHeader(scheme)
    if (!header) {
      unsupported.push(scheme.name)
      continue
    }
    if (headers.some((h) => h.name.toLowerCase() === header.name.toLowerCase())) continue
    headers.push(header)
  }
  return { headers, unsupported }
}

export function toMcpConfig({
  title = '',
  specUrl = '',
  baseUrl = '',
  securitySchemes = [],
  overlayUrls = [],
  localOverlays = false,
  hiddenOperations = 0,
  bridgeId = DEFAULT_BRIDGE_ID,
} = {}) {
  const bridge = MCP_BRIDGES.find((b) => b.id === bridgeId) ?? MCP_BRIDGES[0]
  const warnings = []
  if (!specUrl) return { config: null, warnings: ['noSpecUrl'], headers: [] }
  if (!baseUrl) warnings.push('noBaseUrl')

  const { headers, unsupported } = authHeaders(securitySchemes)
  if (headers.length) warnings.push('authPlaceholder')
  if (unsupported.length) warnings.push('authUnsupported')
  if (overlayUrls.length && !bridge.supportsOverlays) warnings.push('overlaysIgnored')
  if (localOverlays) warnings.push('overlaysLocal')
  if (hiddenOperations) warnings.push('hidden')

  const entry = bridge.build({
    specUrl,
    baseUrl: baseUrl ? String(baseUrl).replace(/\/+$/, '') : '',
    headers,
    overlayUrls: bridge.supportsOverlays ? overlayUrls : [],
  })
  return {
    config: { mcpServers: { [slugify(title) || 'api']: entry } },
    warnings,
    headers,
  }
}

export function toMcpConfigJson(options) {
  const { config, warnings, headers } = toMcpConfig(options)
  return { json: config ? `${JSON.stringify(config, null, 2)}\n` : '', warnings, headers }
}

function serverEntry(options) {
  const { config, warnings, headers } = toMcpConfig(options)
  if (!config) return { name: '', entry: null, warnings, headers }
  const [name, entry] = Object.entries(config.mcpServers)[0]
  return { name, entry, warnings, headers }
}

const SHELL_SAFE = /^[A-Za-z0-9_@%+=:,./-]+$/

function shellQuote(word) {
  const value = String(word)
  if (SHELL_SAFE.test(value)) return value
  return `'${value.replaceAll("'", `'\\''`)}'`
}

export function toMcpCommand(options) {
  const { name, entry, warnings } = serverEntry(options)
  if (!entry) return { command: '', warnings }
  const env = Object.entries(entry.env ?? {}).flatMap(([key, value]) => [
    '--env',
    shellQuote(`${key}=${value}`),
  ])
  // After `--`, flags belong to the bridge: `claude mcp add` would otherwise consume the ones it
  // knows.
  const parts = [
    'claude',
    'mcp',
    'add',
    shellQuote(name),
    ...env,
    '--',
    shellQuote(entry.command),
    ...(entry.args ?? []).map(shellQuote),
  ]
  return { command: parts.join(' '), warnings }
}

function base64Utf8(value) {
  const bytes = new TextEncoder().encode(value)
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

export function toMcpDeepLinks(options) {
  const { name, entry, warnings } = serverEntry(options)
  if (!entry) return { cursor: null, vscode: null, warnings }
  const cursor = `cursor://anysphere.cursor-deeplink/mcp/install?name=${encodeURIComponent(
    name,
  )}&config=${encodeURIComponent(base64Utf8(JSON.stringify(entry)))}`
  // VS Code expects URL-encoded JSON with the name inside, not base64 like Cursor.
  const vscode = `vscode:mcp/install?${encodeURIComponent(JSON.stringify({ name, ...entry }))}`
  return { cursor, vscode, warnings }
}
