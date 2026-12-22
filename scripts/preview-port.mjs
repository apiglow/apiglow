import { createHash } from 'node:crypto'
import { statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export function previewPort({ root, linked, explicit }) {
  if (explicit) return Number(explicit)
  if (!linked) return 4173
  // 20000–29999: below the ephemeral range, and clear of the ports browsers refuse to open.
  return 20000 + (createHash('sha256').update(root).digest().readUInt32BE() % 10000)
}

const root = fileURLToPath(new URL('..', import.meta.url))

export const port = previewPort({
  root,
  // `.git` is a directory in the main checkout and a file in a linked worktree.
  linked: statSync(`${root}.git`, { throwIfNoEntry: false })?.isFile() ?? false,
  explicit: process.env.PORT,
})
