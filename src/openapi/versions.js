export const SUPPORTED_OPENAPI_VERSIONS = ['3.0', '3.1', '3.2']
export const SUPPORTED_SWAGGER_VERSIONS = ['2.0']

export const NEWEST_OPENAPI = '3.2.0'

const SUPPORTED_OPENAPI_RE = new RegExp(
  `^(${SUPPORTED_OPENAPI_VERSIONS.map((v) => v.replace('.', '\\.')).join('|')})(\\.|$)`,
)

export function isSupportedOpenapi(version) {
  return typeof version === 'string' && SUPPORTED_OPENAPI_RE.test(version)
}
