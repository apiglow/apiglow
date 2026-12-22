#!/usr/bin/env node

import { realpathSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { main as audit } from './audit.mjs'
import { main as bake } from './bake.mjs'
import { CliError } from './cli-support.mjs'

const COMMANDS = { audit, bake }

const USAGE = `Usage: apiglow <command> [options]

Commands:
  audit   grade an OpenAPI schema and fail a CI job on what it finds
  bake    write the documentation to disk as static files (sitemap, llms.txt, snapshots)

Run \`apiglow <command> --help\` for the options of a command.`

export async function run(argv) {
  const [name, ...args] = argv
  if (!name || name === '--help' || name === '-h') return { stdout: USAGE }
  const command = COMMANDS[name]
  if (!command) return { stderr: `apiglow: unknown command "${name}"\n\n${USAGE}`, code: 2 }
  try {
    return await command(args)
  } catch (err) {
    return {
      stderr:
        err instanceof CliError ? `apiglow ${name}: ${err.message}` : String(err?.stack ?? err),
      code: 2,
    }
  }
}

// npm installs the bin as a symlink: without `realpathSync` the comparison fails and the command
// silently does nothing.
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const { stdout, stderr, code = 0 } = await run(process.argv.slice(2))
  if (stdout) console.log(stdout)
  if (stderr) console.error(stderr)
  process.exitCode = code
}
