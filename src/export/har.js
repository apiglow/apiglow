import { wireMethod } from '../openapi/methods.js'
import { fileBodyLabel } from '../openapi/body-kind.js'
import { redactEntry } from './redact.js'

function toNameValue(headers) {
  const entries = Array.isArray(headers) ? headers : Object.entries(headers ?? {})
  return entries.map(([name, value]) => ({ name, value }))
}

function queryString(rawUrl) {
  try {
    return [...new URL(rawUrl).searchParams.entries()].map(([name, value]) => ({ name, value }))
  } catch {
    return []
  }
}

export function toHar(entry, { redact = true } = {}) {
  const source = redact ? redactEntry(entry) : entry
  const respHeaders = source.response?.headers ?? []
  const contentType =
    (Array.isArray(respHeaders) ? respHeaders : Object.entries(respHeaders)).find(
      ([name]) => name.toLowerCase() === 'content-type',
    )?.[1] ?? ''
  const postData = harPostData(source.request)
  const httpVersion = harHttpVersion(entry.transfer)
  return {
    log: {
      version: '1.2',
      creator: { name: __APP_NAME__, version: __APP_VERSION__ },
      entries: [
        {
          startedDateTime: new Date(entry.timestamp).toISOString(),
          time: entry.durationMs,
          request: {
            method: wireMethod(entry.method),
            url: source.request.url,
            httpVersion,
            headers: toNameValue(source.request.headers),
            queryString: queryString(source.request.url),
            cookies: [],
            headersSize: -1,
            bodySize: requestBodySize(source.request),
            ...(postData ? { postData } : {}),
          },
          response: source.response
            ? {
                status: source.response.status,
                statusText: source.response.statusText ?? '',
                httpVersion,
                headers: toNameValue(source.response.headers),
                cookies: [],
                content: {
                  ...contentSize(entry.transfer, source.response.body),
                  mimeType: contentType,
                  text: source.response.body ?? '',
                },
                redirectURL: '',
                headersSize: -1,
                bodySize: entry.transfer?.encodedBodySize ?? source.response.body?.length ?? 0,
                ...transferSizeField(entry.transfer),
              }
            : emptyResponse(httpVersion),
          cache: {},
          timings: harTimings(entry),
        },
      ],
    },
  }
}

// HAR 1.2 requires `time` to equal the sum of the timings: `receive` is the remainder, never a
// separate measure.
function harTimings(entry) {
  const total = entry.durationMs ?? 0
  if (entry.headersMs == null) return { send: 0, wait: total, receive: 0 }
  const wait = Math.min(entry.headersMs, total)
  return { send: 0, wait, receive: total - wait }
}

function contentSize(transfer, body) {
  const decoded = transfer?.decodedBodySize
  if (!decoded) return { size: body?.length ?? 0 }
  return { size: decoded, compression: decoded - (transfer.encodedBodySize ?? 0) }
}

function harHttpVersion(transfer) {
  return transfer?.protocol ?? ''
}

// Not in HAR 1.2: `_transferSize` is Chrome's own field.
function transferSizeField(transfer) {
  if (!transfer?.encodedBodySize) return {}
  return { _transferSize: transfer.transferSize ?? 0 }
}

function contentTypeOf(headers, fallback = 'text/plain') {
  const entries = Array.isArray(headers) ? headers : Object.entries(headers ?? {})
  return entries.find(([name]) => name.toLowerCase() === 'content-type')?.[1] ?? fallback
}

function harPostData(request) {
  if (request.form) {
    return {
      mimeType: contentTypeOf(request.headers, 'multipart/form-data'),
      params: request.form.map((f) =>
        f.fileName !== undefined
          ? { name: f.name, fileName: f.fileName }
          : { name: f.name, value: f.value },
      ),
      text: request.body ?? '',
    }
  }
  if (request.bodyFile) {
    return {
      mimeType: contentTypeOf(request.headers, request.bodyFile.type || 'application/octet-stream'),
      text: '',
      comment: fileBodyLabel(request.bodyFile),
    }
  }
  if (request.body) return { mimeType: contentTypeOf(request.headers), text: request.body }
  return null
}

function requestBodySize(request) {
  if (request.bodyFile) return request.bodyFile.size ?? 0
  return request.body ? request.body.length : 0
}

function emptyResponse(httpVersion) {
  return {
    status: 0,
    statusText: '',
    httpVersion,
    headers: [],
    cookies: [],
    content: { size: 0, mimeType: '', text: '' },
    redirectURL: '',
    headersSize: -1,
    bodySize: 0,
  }
}
