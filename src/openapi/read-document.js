import { isAlias, LineCounter, parseDocument, Scalar, visit } from 'yaml'

// Duplicated in `loader.js`, which must not import this module.
const LOOKS_LIKE_JSON = /^\s*[[{]/

// Duplicated in the audit rule `document-syntax`, which must not import a YAML parser.
const JSON_PROBLEM = 'json'

// Guards against exponential alias expansion ("billion laughs"). `yaml`'s default of 100 would
// refuse legitimate documents.
const MAX_ALIAS_COUNT = 10_000

export function readDocument(input) {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input
  if (!LOOKS_LIKE_JSON.test(text)) return readYaml(text)
  try {
    return { document: JSON.parse(text), problems: [] }
  } catch (err) {
    const yaml = readYaml(text)
    return {
      document: yaml.document,
      problems: [jsonProblem(text, err, yaml.problems[0])],
    }
  }
}

function readYaml(text) {
  const lines = new LineCounter()
  const doc = parseDocument(text, {
    lineCounter: lines,
    uniqueKeys: true,
    // `<<` merge keys: ref-parser's YAML parser reads them, and both readings must agree.
    merge: true,
    prettyErrors: false,
    // Not 'silent': `yaml` would then stop reporting a second document in the stream.
    logLevel: 'error',
  })
  const at = (offset) => {
    const { line, col } = lines.linePos(offset)
    return { line, column: col }
  }
  const problems = doc.errors.map((error) => ({
    code: error.code,
    ...at(error.pos[0]),
    detail: firstLine(error.message),
  }))
  // An alias without a prior anchor makes the whole `toJS` conversion throw: it is replaced with
  // null.
  const anchors = new Set()
  visit(doc, (_key, node) => {
    if (isAlias(node)) {
      if (anchors.has(node.source)) return undefined
      problems.push({
        code: 'BAD_ALIAS',
        ...at(node.range?.[0] ?? 0),
        detail: `Unresolved alias (the anchor must be set before the alias): ${node.source}`,
      })
      return new Scalar(null)
    }
    if (node?.anchor) anchors.add(node.anchor)
    return undefined
  })
  return { document: toJS(doc, problems, at), problems: placed(problems), ast: doc }
}

function placed(problems) {
  const seen = new Set()
  return problems
    .sort((a, b) => a.line - b.line || a.column - b.column)
    .filter(({ line, column }) => !seen.has(`${line}:${column}`) && seen.add(`${line}:${column}`))
}

function toJS(doc, problems, at) {
  try {
    return doc.toJS({ maxAliasCount: MAX_ALIAS_COUNT }) ?? undefined
  } catch (err) {
    let first = null
    visit(doc, {
      Alias(_key, node) {
        first ??= node
        return new Scalar(null)
      },
    })
    problems.push({ code: 'ALIAS_COUNT', ...at(first?.range?.[0] ?? 0), detail: err.message })
    try {
      return doc.toJS() ?? undefined
    } catch {
      return undefined
    }
  }
}

// V8 says "at position N (line L column C)", Firefox "at line L column C", others give no
// position.
function jsonProblem(text, err, fallback) {
  const message = firstLine(err?.message ?? String(err))
  const lineColumn = /line (\d+) column (\d+)/.exec(message)
  const position = /position (\d+)/.exec(message)
  let where
  if (lineColumn) where = { line: Number(lineColumn[1]), column: Number(lineColumn[2]) }
  else if (position) where = offsetPosition(text, Number(position[1]))
  else if (/end of/i.test(message)) where = offsetPosition(text, text.length)
  else if (fallback) where = { line: fallback.line, column: fallback.column }
  else where = { line: 1, column: 1 }
  return { code: JSON_PROBLEM, ...where, detail: message }
}

function offsetPosition(text, offset) {
  let line = 1
  let start = 0
  for (let i = 0; i < offset && i < text.length; i += 1) {
    if (text.charCodeAt(i) === 10) {
      line += 1
      start = i + 1
    }
  }
  return { line, column: offset - start + 1 }
}

function firstLine(message) {
  return String(message).split('\n')[0].trim()
}
