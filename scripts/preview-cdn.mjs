import { spawnSync } from 'node:child_process'
import { createReadStream, existsSync, mkdtempSync, readFileSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { extname, join, normalize, sep } from 'node:path'
import { createServer } from 'node:http'
import { fileURLToPath } from 'node:url'
import { port } from './preview-port.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const cdnPrefix = `/npm/${pkg.name}@${pkg.version}/`
const cdnAlias = `/npm/${pkg.name}@current/`

function checkDemoVersion() {
  const page = join(root, 'demo/cdn-install.html')
  const html = readFileSync(page, 'utf8')
  const declared = /\/npm\/([^@"']+)@([^/"']+)\//.exec(html)
  if (!declared) {
    console.error(`✖ ${page}: no /npm/<name>@<version>/ script URL found`)
    process.exit(1)
  }
  const [url, name, version] = declared
  if (name !== pkg.name || version !== pkg.version) {
    console.error(
      `✖ demo/cdn-install.html points at ${url} but package.json says ` +
        `${pkg.name}@${pkg.version}.\n  Fix the <script src> in demo/cdn-install.html.`,
    )
    process.exit(1)
  }
}

function run(cmd, args, opts = {}) {
  const result = spawnSync(cmd, args, { cwd: root, stdio: 'inherit', ...opts })
  if (result.status !== 0) {
    console.error(`✖ ${cmd} ${args.join(' ')} failed`)
    process.exit(1)
  }
  return result
}

checkDemoVersion()

console.log('→ npm run build')
run('npm', ['run', 'build'])

const workDir = mkdtempSync(join(tmpdir(), 'apiglow-cdn-'))
console.log('→ npm pack')
const packResult = spawnSync('npm', ['pack', '--pack-destination', workDir], {
  cwd: root,
  encoding: 'utf8',
})
if (packResult.status !== 0) {
  console.error(packResult.stderr)
  process.exit(1)
}
const tarball = packResult.stdout.trim().split('\n').at(-1)
console.log(`→ extracting ${tarball}`)
run('tar', ['-xzf', join(workDir, tarball), '-C', workDir])
const packageDir = join(workDir, 'package')

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.yaml': 'application/yaml',
  '.yml': 'application/yaml',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.map': 'application/json',
}

const SERVED_PREFIXES = ['demo/', 'docs-pages/', 'tests/e2e/fixtures/', 'tests/e2e/baked/']

function resolveFile(pathname) {
  for (const prefix of [cdnPrefix, cdnAlias]) {
    if (pathname.startsWith(prefix)) return { base: packageDir, rel: pathname.slice(prefix.length) }
  }
  // Normalize before the allowlist check, or `demo/../docs/x` passes it.
  const rel = normalize(pathname === '/' ? 'demo/cdn-install.html' : pathname.slice(1))
  if (!SERVED_PREFIXES.some((prefix) => rel.startsWith(prefix))) return null
  return { base: root, rel }
}

createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`)
  const resolved = resolveFile(decodeURIComponent(url.pathname))
  if (!resolved) {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
    res.end(`404 — ${url.pathname}`)
    return
  }
  const { base, rel } = resolved
  const filePath = join(base, normalize(rel))
  if (!filePath.startsWith(base.endsWith(sep) ? base : base + sep)) {
    res.writeHead(403).end('Forbidden')
    return
  }
  if (!existsSync(filePath) || !statSync(filePath).isFile()) {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
    res.end(`404 — ${url.pathname}`)
    return
  }
  res.writeHead(200, {
    'content-type': TYPES[extname(filePath)] ?? 'application/octet-stream',
    'access-control-allow-origin': '*',
    ...(rel.endsWith('demo/mock-sw.js') ? { 'service-worker-allowed': '/' } : {}),
  })
  createReadStream(filePath).pipe(res)
}).listen(port, () => {
  console.log(`\nCDN preview → http://localhost:${port}/`)
  console.log(
    `   bundle served from the tarball: http://localhost:${port}${cdnPrefix}dist/app.js\n`,
  )
})
