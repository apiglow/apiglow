import { isArazzoDocument, parseArazzo } from '../import/arazzo.js'
import { parseDocumentText } from '../openapi/loader.js'
import { decodeScenarioFile, isConfigScenarioId } from './model.js'

export async function loadConfigScenarios(entries, { ops = [], fetchText } = {}) {
  const declared = entries ?? []
  const documents = await Promise.all(declared.map((entry) => readEntry(entry, fetchText)))
  // All entry ids are reserved first: a `workflowId` must not take another entry's route.
  const claimed = new Set(declared.map((entry) => entry.id))
  const records = []
  declared.forEach((entry, index) => {
    // Released while the entry resolves: its own workflow may carry the entry's id.
    claimed.delete(entry.id)
    records.push(...resolveEntry(entry, documents[index], { ops, claimed }))
    claimed.add(entry.id)
  })
  return records
}

export async function publishedScenarios(entries, { ops = [], fetchText, onSkip } = {}) {
  const records = await loadConfigScenarios(entries, { ops, fetchText })
  const published = []
  for (const record of records) {
    if (!record.scenario) {
      onSkip?.(record)
      continue
    }
    published.push({
      id: record.id,
      title: record.title,
      scenario: record.scenario,
      arazzo: record.arazzo,
      url: record.url,
    })
  }
  return published
}

async function readEntry(entry, fetchText) {
  if (entry.document) return { document: entry.document }
  try {
    return { document: await parseDocumentText(await fetchText(entry.url)) }
  } catch (err) {
    return { error: { code: 'scenario-unreachable', url: entry.url, cause: err } }
  }
}

function resolveEntry(entry, read, { ops, claimed }) {
  const base = {
    entryId: entry.id,
    url: entry.url ?? '',
    pinned: entry.pinned === true,
    arazzo: null,
  }
  const failed = (error, warnings = []) => [
    { ...base, id: entry.id, title: entry.title || entry.id, scenario: null, warnings, error },
  ]
  if (read.error) return failed(read.error)
  if (isArazzoDocument(read.document)) {
    const { scenarios, warnings, errors } = parseArazzo(read.document, {
      ops,
      source: 'config',
      id: (workflowId, position) =>
        claim(claimed, entry, isConfigScenarioId(workflowId) ? workflowId : rank(entry, position)),
    })
    if (!scenarios.length) return failed(errors[0] ?? { code: 'arazzo-no-workflow' }, warnings)
    return scenarios.map((scenario) => ({
      ...base,
      arazzo: read.document,
      id: scenario.id,
      title: (scenarios.length === 1 && entry.title) || scenario.name || scenario.id,
      scenario,
      warnings,
      error: null,
    }))
  }
  const { scenario, errors } = decodeScenarioFile(read.document, {
    source: 'config',
    id: entry.id,
  })
  if (!scenario) return failed(errors[0] ?? { code: 'file-invalid' })
  return [
    {
      ...base,
      id: scenario.id,
      title: entry.title || scenario.name || entry.id,
      scenario,
      warnings: errors,
      error: null,
    },
  ]
}

function claim(claimed, entry, wanted) {
  let id = wanted
  if (claimed.has(id)) id = `${entry.id}.${wanted}`
  for (let n = 2; claimed.has(id); n += 1) id = `${entry.id}.${wanted}-${n}`
  claimed.add(id)
  return id
}

function rank(entry, position) {
  return `${entry.id}-${position + 1}`
}
