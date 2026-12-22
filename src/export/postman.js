import { wireMethod } from '../openapi/methods.js'
import { redactEntry } from './redact.js'

const SCHEMA_URL = 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json'

function parseUrlParts(rawUrl) {
  let url
  try {
    url = new URL(rawUrl)
  } catch {
    return { raw: rawUrl, path: rawUrl.split('?')[0].split('/').filter(Boolean), query: [] }
  }
  return {
    raw: rawUrl,
    protocol: url.protocol.replace(':', ''),
    host: url.hostname.split('.'),
    ...(url.port ? { port: url.port } : {}),
    path: url.pathname.split('/').filter(Boolean),
    query: [...url.searchParams.entries()].map(([key, value]) => ({ key, value })),
  }
}

function postmanBody(request, isJson) {
  if (request.form) {
    return {
      mode: 'formdata',
      formdata: request.form.map((f) =>
        f.fileName !== undefined
          ? { key: f.name, type: 'file', src: f.fileName }
          : { key: f.name, type: 'text', value: f.value },
      ),
    }
  }
  if (request.bodyFile) return { mode: 'file', file: { src: request.bodyFile.name } }
  if (request.body == null || request.body === '') return null
  return {
    mode: 'raw',
    raw: request.body,
    ...(isJson ? { options: { raw: { language: 'json' } } } : {}),
  }
}

export function toPostmanCollection(entry, { redact = true } = {}) {
  const source = redact ? redactEntry(entry) : entry
  const headers = Array.isArray(source.request.headers)
    ? source.request.headers
    : Object.entries(source.request.headers ?? {})
  const name = `${entry.method.toUpperCase()} ${entry.path ?? entry.opId ?? ''}`.trim()
  const isJson = headers.some(([k, v]) => k.toLowerCase() === 'content-type' && /json/i.test(v))
  const body = postmanBody(source.request, isJson)

  return {
    info: { name, schema: SCHEMA_URL },
    item: [
      {
        name: entry.opId ?? name,
        request: {
          method: wireMethod(entry.method),
          header: headers.map(([key, value]) => ({ key, value })),
          url: parseUrlParts(source.request.url),
          ...(body ? { body } : {}),
        },
        response: [],
      },
    ],
  }
}
