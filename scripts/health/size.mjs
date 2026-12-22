import { headline, read, section, walk } from './lib.mjs'

const FLAG = 800

const OPENER =
  /^(\s*)(?:export\s+)?(?:(?:async\s+)?function\*?\s+([\w$]+)|(?:const|let)\s+([\w$]+)\s*=\s*(?:async\s*)?(?:function\*?\s*)?\(|(?:static\s+)?(?:async\s+)?(?:get\s+|set\s+)?(#?[\w$]+)\s*\()/
const CONTROL = /^(?:if|for|while|switch|catch|do|return|else|await|typeof)$/

function declarations(lines) {
  const out = []
  for (const [i, line] of lines.entries()) {
    const head = line.trimEnd()
    const wrapped = head.endsWith('(')
    if (!head.endsWith('{') && !wrapped) continue
    const m = OPENER.exec(line)
    const name = m?.[2] ?? m?.[3] ?? m?.[4]
    if (!name || CONTROL.test(name)) continue
    const indent = m[1]
    let body = i
    if (wrapped) {
      // `foo(` also opens a multi-line call; only a declaration closes on `) {`.
      const paren = lines.findIndex((l, j) => j > i && l.startsWith(`${indent})`))
      if (paren < 0 || lines[paren].trimEnd() !== `${indent}) {`) continue
      body = paren
      // `setTimeout(() => {` matches OPENER too; a declaration closes its parameter list first.
    } else if (m[4] && !head.endsWith(') {')) continue
    const closer = `${indent}}`
    let end = lines.length - 1
    for (let j = body + 1; j < lines.length; j++) {
      if (lines[j].startsWith(closer)) {
        end = j
        break
      }
    }
    out.push({ name, start: i + 1, end: end + 1, indent: indent.length, length: end - i + 1 })
  }
  return out
}

const flagged = []
const files = walk('src')
let total = 0
for (const file of files) {
  const text = read(file)
  const lines = text.split('\n')
  const count = text.endsWith('\n') ? lines.length - 1 : lines.length
  total += count
  if (count <= FLAG) continue
  const decls = declarations(lines)
  const longest = decls.reduce((a, b) => (b.length > (a?.length ?? 0) ? b : a), null)
  const nested = longest
    ? decls.filter(
        (d) => d.start > longest.start && d.end <= longest.end && d.indent > longest.indent,
      ).length
    : 0
  flagged.push({ file, lines: count, longest, nested })
}
flagged.sort((a, b) => b.lines - a.lines)

headline(
  'files over 800 lines',
  flagged.length,
  `of ${files.length} files / ${total} lines in src/`,
)
section(
  'flagged',
  flagged.map(
    (f) =>
      `${f.lines}  ${f.file}` +
      (f.longest
        ? ` — longest: ${f.longest.name}() ${f.longest.length} lines, ${f.nested} nested declarations`
        : ''),
  ),
)
