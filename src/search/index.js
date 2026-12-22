// Same value as MAX_AUTO_DEPTH in schema-view.js: deeper fields are not visible without
// unfolding.
const MAX_DEPTH = 3

// Do not skip `circular` nodes: the flag marks a cycle's entry node, which still carries its
// properties.
function collectProperties(schema, depth, seen, out) {
  if (!schema || depth > MAX_DEPTH || seen.has(schema)) return
  seen.add(schema)
  for (const prop of schema.properties ?? []) {
    out.add(prop.name)
    collectProperties(prop.schema, depth + 1, seen, out)
  }
  if (typeof schema.additionalProperties === 'object') {
    collectProperties(schema.additionalProperties, depth + 1, seen, out)
  }
  if (schema.items) collectProperties(schema.items, depth, seen, out)
  for (const item of schema.tupleItems ?? []) collectProperties(item, depth, seen, out)
  for (const variant of schema.composite?.variants ?? [])
    collectProperties(variant, depth, seen, out)
}

function operationEntry(op, group = null) {
  const names = new Set()
  const seen = new Set()
  for (const param of op.parameters ?? []) {
    names.add(param.name)
    collectProperties(param.schema, 1, seen, names)
  }
  for (const content of op.requestBody?.contents ?? [])
    collectProperties(content.schema, 0, seen, names)
  for (const response of op.responses ?? []) {
    for (const content of response.contents ?? []) collectProperties(content.schema, 0, seen, names)
    for (const header of response.headers ?? []) {
      names.add(header.name)
      collectProperties(header.schema, 1, seen, names)
    }
  }
  const properties = [...names]
  return {
    type: 'op',
    id: op.id,
    title: op.summary || op.path,
    method: op.method,
    path: op.path,
    group,
    primary: [op.summary, op.operationId].filter(Boolean).map((f) => String(f).toLowerCase()),
    secondary: [op.path, op.method].map((f) => String(f).toLowerCase()),
    description: String(op.description ?? '').toLowerCase(),
    properties,
    propertiesLower: properties.map((name) => name.toLowerCase()),
  }
}

function pageEntry(page) {
  const title = page.title ?? page.slug
  return {
    type: 'page',
    id: page.slug,
    title,
    group: null,
    primary: [title, page.slug].map((f) => String(f).toLowerCase()),
    secondary: [],
    description: '',
    properties: [],
    propertiesLower: [],
  }
}

function pageSectionEntry(section) {
  const title = section.heading || section.pageTitle
  return {
    type: 'page-section',
    id: `${section.slug}#${section.anchor ?? ''}`,
    slug: section.slug,
    anchor: section.anchor ?? null,
    title,
    group: section.pageTitle,
    primary: [title].map((f) => String(f).toLowerCase()),
    secondary: [],
    description: String(section.text ?? '').toLowerCase(),
    properties: [],
    propertiesLower: [],
  }
}

function scenarioEntry(scenario) {
  const title = scenario.title ?? scenario.id
  return {
    type: 'scenario',
    id: scenario.id,
    title,
    group: null,
    primary: [title].map((f) => String(f).toLowerCase()),
    secondary: (scenario.stepTitles ?? []).map((f) => String(f).toLowerCase()),
    description: String(scenario.description ?? '').toLowerCase(),
    properties: [],
    propertiesLower: [],
  }
}

export function buildSearchIndex(model, pages = [], scenarios = [], sections = []) {
  const groupOf = new Map()
  for (const group of model.groups) {
    for (const id of group.operationIds) {
      if (!groupOf.has(id)) groupOf.set(id, group.summary ?? group.tag ?? null)
    }
  }
  return [
    ...pages.map(pageEntry),
    ...sections.map(pageSectionEntry),
    ...scenarios.map(scenarioEntry),
    ...model.operations.map((op) => operationEntry(op, groupOf.get(op.id) ?? null)),
    ...(model.webhooks ?? []).map((webhook) => ({ ...operationEntry(webhook), type: 'webhook' })),
  ]
}

const SCORE_PRIMARY_PREFIX = 120
const SCORE_PRIMARY = 100
const SCORE_SECONDARY = 70
const SCORE_PROPERTY = 40
const SCORE_DESCRIPTION = 15

export function searchIndex(entries, query, limit = 20) {
  const tokens = String(query ?? '')
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
  if (!tokens.length) return []

  const results = []
  for (const entry of entries) {
    let score = 0
    const matchedProperties = new Set()
    let allTokensMatch = true
    for (const token of tokens) {
      let tokenScore = 0
      if (entry.primary.some((field) => field.startsWith(token))) tokenScore = SCORE_PRIMARY_PREFIX
      else if (entry.primary.some((field) => field.includes(token))) tokenScore = SCORE_PRIMARY
      else if (entry.secondary.some((field) => field.includes(token))) tokenScore = SCORE_SECONDARY
      else {
        for (let i = 0; i < entry.propertiesLower.length; i += 1) {
          if (entry.propertiesLower[i].includes(token)) {
            tokenScore = SCORE_PROPERTY
            matchedProperties.add(entry.properties[i])
          }
        }
        if (!tokenScore && entry.description.includes(token)) tokenScore = SCORE_DESCRIPTION
      }
      if (!tokenScore) {
        allTokensMatch = false
        break
      }
      score += tokenScore
    }
    if (!allTokensMatch) continue
    results.push({
      entry,
      type: entry.type,
      id: entry.id,
      title: entry.title,
      method: entry.method,
      path: entry.path,
      group: entry.group,
      slug: entry.slug,
      anchor: entry.anchor,
      score,
      matchedProperties: [...matchedProperties],
    })
  }
  results.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title))
  return results.slice(0, limit)
}
