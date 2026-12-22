import { createAuditContext } from '../src/audit/engine.js'
import { normalizeDocument } from '../src/openapi/model.js'

export function auditInput(document, { source = document, hide } = {}) {
  return { source, document, model: normalizeDocument(document, { hide }) }
}

export function auditContext(document, options = {}) {
  return createAuditContext(auditInput(document, options))
}

export function doc(overrides = {}) {
  return {
    openapi: '3.1.0',
    info: { title: 'Audit', version: '1' },
    servers: [{ url: 'https://api.example.com' }],
    paths: {},
    ...overrides,
  }
}

export const okResponse = { 200: { description: 'OK' } }
