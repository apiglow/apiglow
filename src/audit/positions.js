import { isAlias, isMap, isScalar, isSeq } from 'yaml'
import { readDocument } from '../openapi/read-document.js'
import { escapePointerToken, pointerFrom, unescapePointerToken } from '../scenarios/pointer.js'

export function sourceIndex(text) {
  const body = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
  const read = readDocument(body)
  let offsets = null
  let lines = null
  const find = (pointer) => {
    offsets ??= read.ast ? yamlOffsets(read.ast) : jsonOffsets(body)
    let at = pointer
    while (!offsets.has(at)) at = at.slice(0, Math.max(0, at.lastIndexOf('/')))
    return { offset: offsets.get(at), exact: at === pointer }
  }
  return {
    document: read.document,
    find,
    locate(pointer) {
      lines ??= lineIndex(body)
      return lines(find(pointer).offset)
    },
  }
}

function yamlOffsets(doc) {
  const offsets = new Map([['', 0]])
  // Explicit stack, not recursion: the file's nesting depth is unbounded.
  const pending = [[doc.contents, '']]
  while (pending.length) {
    const [node, pointer] = pending.pop()
    if (!node || isAlias(node)) continue
    if (isMap(node)) {
      for (const { key, value } of node.items) {
        if (!isScalar(key)) continue
        const at = `${pointer}/${escapePointerToken(key.value === null ? '' : String(key.value))}`
        offsets.set(at, key.range[0])
        pending.push([value, at])
      }
    } else if (isSeq(node)) {
      for (const [index, item] of node.items.entries()) {
        const at = `${pointer}/${index}`
        if (item?.range) offsets.set(at, item.range[0])
        pending.push([item, at])
      }
    }
  }
  return offsets
}

// Scans the text instead of reusing the YAML parser, an order of magnitude slower on a large JSON
// file.
function jsonOffsets(text) {
  const offsets = new Map([['', 0]])
  const stack = []
  let i = 0
  const skipSpace = () => {
    while (i < text.length) {
      const c = text.charCodeAt(i)
      if (c !== 32 && c !== 10 && c !== 13 && c !== 9) return
      i += 1
    }
  }
  const skipString = () => {
    i += 1
    while (i < text.length) {
      const c = text.charCodeAt(i)
      i += c === 92 ? 2 : 1
      if (c === 34) return
    }
  }
  const close = () => {
    for (;;) {
      skipSpace()
      if (!stack.length) return
      const c = text[i]
      i += 1
      if (c === ',') return
      stack.pop()
    }
  }
  const value = (pointer) => {
    skipSpace()
    const c = text[i]
    if (c === '{' || c === '[') {
      stack.push({ pointer, array: c === '[', index: 0 })
      i += 1
      return
    }
    if (c === '"') skipString()
    else while (i < text.length && !/[\s,\]}]/.test(text[i])) i += 1
    close()
  }
  value('')
  while (stack.length && i < text.length) {
    skipSpace()
    const top = stack.at(-1)
    if (text[i] === '}' || text[i] === ']') {
      i += 1
      stack.pop()
      close()
      continue
    }
    if (top.array) {
      const at = `${top.pointer}/${top.index}`
      top.index += 1
      offsets.set(at, i)
      value(at)
      continue
    }
    const start = i
    skipString()
    const key = JSON.parse(text.slice(start, i))
    skipSpace()
    i += 1
    const at = `${top.pointer}/${escapePointerToken(key)}`
    offsets.set(at, start)
    value(at)
  }
  return offsets
}

function lineIndex(text) {
  const starts = [0]
  for (let i = 0; i < text.length; i += 1) if (text.charCodeAt(i) === 10) starts.push(i + 1)
  return (offset) => {
    let low = 0
    let high = starts.length - 1
    while (low < high) {
      const mid = (low + high + 1) >> 1
      if (starts[mid] <= offset) low = mid
      else high = mid - 1
    }
    return { line: low + 1, column: offset - starts[low] + 1 }
  }
}

export function sourcePointer(dataPath, { document, loadDocument }) {
  const segments = dataPath.split('/').slice(1).map(unescapePointerToken)
  let file = null
  let root = document
  let node = root
  let at = []
  const refs = []
  for (let jumps = 0, i = 0; i < segments.length; ) {
    const segment = segments[i]
    if (node && typeof node === 'object' && segment in node) {
      node = node[segment]
      at.push(segment)
      i += 1
      continue
    }
    const ref = node && typeof node === 'object' && typeof node.$ref === 'string' ? node.$ref : null
    if (!ref || jumps >= MAX_JUMPS) break
    jumps += 1
    const [target, encoded = ''] = ref.split('#')
    const fragment = safeDecode(encoded)
    const loaded = target ? loadDocument(target, file) : { file, document: root }
    const targetAt = fragment.split('/').slice(1).map(unescapePointerToken)
    const targetNode = targetAt.reduce(
      (current, key) => (current && typeof current === 'object' ? current[key] : undefined),
      loaded?.document,
    )
    if (targetNode === undefined) break
    refs.push({ file, pointer: pointerFrom(at) })
    file = loaded.file
    root = loaded.document
    at = targetAt
    node = targetNode
  }
  return { file, pointer: pointerFrom(at), refs }
}

const MAX_JUMPS = 32

function safeDecode(text) {
  try {
    return decodeURIComponent(text)
  } catch {
    return text
  }
}
