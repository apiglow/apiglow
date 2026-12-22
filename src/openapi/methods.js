export const HTTP_METHODS = [
  'get',
  'put',
  'post',
  'delete',
  'options',
  'head',
  'patch',
  'trace',
  'query',
]

// HTTP methods are case-sensitive: a 3.2 `additionalOperations` method is sent as written,
// `purge` is not `PURGE`.
export function wireMethod(method) {
  const text = String(method)
  return HTTP_METHODS.includes(text.toLowerCase()) ? text.toUpperCase() : text
}

export function canHaveBody(method) {
  return !['GET', 'HEAD'].includes(wireMethod(method))
}
