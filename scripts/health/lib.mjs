import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

export const root = fileURLToPath(new URL('../..', import.meta.url))

export function walk(dir, ext = '.js') {
  const out = []
  for (const name of readdirSync(join(root, dir)).sort()) {
    const rel = `${dir}/${name}`
    if (statSync(join(root, rel)).isDirectory()) out.push(...walk(rel, ext))
    else if (name.endsWith(ext)) out.push(rel)
  }
  return out
}

export function read(rel) {
  return readFileSync(join(root, rel), 'utf8')
}

export const rel = (abs) => relative(root, abs)

export function headline(label, value, detail = '') {
  console.log(`${label}: ${value}${detail ? ` ${detail}` : ''}`)
}

export function section(title, lines) {
  if (!lines.length) return
  console.log(`\n  ${title}`)
  for (const line of lines) console.log(`    ${line}`)
}
