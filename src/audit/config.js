import { SEVERITIES } from './constants.js'
import { RULES } from './rules/index.js'
import { isObject } from './value-check.js'

const RULE_OFF = 'off'
const OVERRIDE_KEYS = new Set(['paths', 'rules', 'reason'])
const SETTINGS = [...SEVERITIES, RULE_OFF]

export function readAuditConfig(raw, rules = RULES) {
  const known = new Set(rules.map((rule) => rule.id))
  const errors = []
  const config = { rules: {}, overrides: [] }
  if (raw == null) return { config, errors }
  if (!isObject(raw)) return { config, errors: ['audit: expected an object'] }

  config.rules = readRules(raw.rules, 'audit.rules', known, errors)
  if (raw.overrides !== undefined && !Array.isArray(raw.overrides)) {
    errors.push('audit.overrides: expected a list')
  }
  for (const [index, entry] of (Array.isArray(raw.overrides) ? raw.overrides : []).entries()) {
    const at = `audit.overrides[${index}]`
    if (!isObject(entry)) {
      errors.push(`${at}: expected an object`)
      continue
    }
    const paths = Array.isArray(entry.paths) ? entry.paths : []
    const valid = paths.filter((path) => typeof path === 'string' && path.startsWith('/'))
    if (!paths.length || valid.length !== paths.length) {
      errors.push(`${at}.paths: expected a list of JSON pointers, each starting with "/"`)
    }
    if (entry.rules === undefined) errors.push(`${at}.rules: missing — an override changes rules`)
    const rules = readRules(entry.rules, `${at}.rules`, known, errors)
    if (entry.reason !== undefined && typeof entry.reason !== 'string') {
      errors.push(`${at}.reason: expected text`)
    }
    for (const key of Object.keys(entry)) {
      if (!OVERRIDE_KEYS.has(key)) errors.push(`${at}.${key}: unknown key`)
    }
    if (!valid.length || !Object.keys(rules).length) continue
    config.overrides.push({ paths: valid, matchers: valid.map(pointerMatcher), rules })
  }
  for (const key of Object.keys(raw)) {
    if (key !== 'rules' && key !== 'overrides') errors.push(`audit.${key}: unknown key`)
  }
  return { config, errors }
}

function readRules(raw, at, known, errors) {
  const rules = {}
  if (raw === undefined) return rules
  if (!isObject(raw)) {
    errors.push(`${at}: expected an object`)
    return rules
  }
  for (const [id, setting] of Object.entries(raw)) {
    if (!known.has(id)) errors.push(`${at}: unknown rule "${id}"`)
    else if (!SETTINGS.includes(setting)) {
      errors.push(`${at}.${id}: ${JSON.stringify(setting)} is not one of ${SETTINGS.join(', ')}`)
    } else rules[id] = setting
  }
  return rules
}

export function severityResolver(config) {
  return (rule) => {
    const configured = config?.rules?.[rule.id]
    const overrides = (config?.overrides ?? []).filter((entry) => rule.id in entry.rules)
    if (configured === RULE_OFF && !overrides.length) return null
    return (dataPath, own = rule.severity) => {
      let setting = configured ?? own
      for (const entry of overrides) {
        if (entry.matchers.some((matches) => matches(dataPath))) setting = entry.rules[rule.id]
      }
      return setting === RULE_OFF ? null : setting
    }
  }
}

export function auditProfile(config) {
  const rules = config?.rules ?? {}
  const overrides = config?.overrides?.length ?? 0
  return { custom: Object.keys(rules).length > 0 || overrides > 0, rules, overrides }
}

function pointerMatcher(pattern) {
  const source = pattern
    .split('/')
    .slice(1)
    .map((segment) =>
      segment === '**' ? '(?:/[^/]*)*' : `/${segment.split('*').map(escapeRegExp).join('[^/]*')}`,
    )
    .join('')
  const regex = new RegExp(`^${source}(?:/.*)?$`)
  return (dataPath) => regex.test(dataPath)
}

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
