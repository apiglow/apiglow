import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { bake } from '../scripts/bake.mjs'
import { run as cli } from '../scripts/cli.mjs'

const BASE = new URL('../', import.meta.url)
const SITE = 'https://docs.example.com/'

const PETSTORE = {
  openapi: { url: '/tests/e2e/fixtures/e2e-api.json' },
  environments: [{ name: 'e2e', baseUrl: 'https://api.e2e.test/v1' }],
  docsPages: [
    {
      title: 'Getting started',
      url: '/tests/e2e/fixtures/getting-started.md',
      slug: 'getting-started',
    },
  ],
  scenarios: [
    { id: 'onboarding', title: 'Onboarding', url: '/tests/e2e/fixtures/e2e-scenario.json' },
  ],
}

const run = (config, options = {}) => bake({ config, base: BASE, siteUrl: SITE, ...options })

const paths = (files) => [...files.keys()].sort()

const BAKED = /^(op|page|scenario)\/|^(overview\.html|llms\.txt|llms-full\.txt|sitemap\.xml)$/

const THIRD_PARTY = {
  ...PETSTORE,
  scenarios: [{ id: 'pets', url: '/tests/e2e/fixtures/e2e-third-party.arazzo.yaml' }],
}

const CARRIED = {
  arazzo: '1.1.0',
  info: { title: 'Carried', version: '1.0.0' },
  sourceDescriptions: [
    { name: 'petstore', url: 'https://api.production.test/openapi.json', type: 'openapi' },
  ],
  workflows: [
    {
      workflowId: 'read-account',
      summary: 'Read the account',
      steps: [{ stepId: 'account', operationId: 'getAccount' }],
    },
  ],
}

const recipeIn = (files, path) => JSON.parse(files.get(path))

function bakedLinks(text) {
  return [...String(text).matchAll(/https:\/\/docs\.example\.com\/[^\s)<">]+/g)]
    .map((m) => m[0].slice(SITE.length))
    .filter((path) => BAKED.test(path))
}

describe('bake', () => {
  it('writes the tree of docs/seo.md §4', async () => {
    const { files, warnings } = await run(PETSTORE)
    expect(warnings).toEqual([])
    expect(paths(files)).toMatchSnapshot()
  })

  it('fills the declared environment variables into the base URL it publishes', async () => {
    const regional = {
      ...PETSTORE,
      environments: [
        { name: 'e2e', baseUrl: 'https://{{region}}.e2e.test/v1', variables: { region: 'api' } },
      ],
    }
    const { files } = await run(regional)
    expect(files.get('llms.txt')).toContain('Base URL: https://api.e2e.test/v1')
    const secret = {
      ...regional,
      environments: [
        { ...regional.environments[0], variables: { region: { value: 'api', sensitive: true } } },
      ],
    }
    const { files: fallback } = await run(secret)
    expect(fallback.get('llms.txt')).not.toContain('{{region}}')
    expect(fallback.get('llms.txt')).toContain('Base URL: https://api.e2e.test/v1')
  })

  it('emits a snapshot, a mirror and a sitemap entry per route', async () => {
    const { files } = await run(PETSTORE)
    expect(files.get('sitemap.xml')).toMatchSnapshot()
    expect(files.get('op/listPets.html')).toMatchSnapshot()
    expect(files.get('page/getting-started.md')).toMatchSnapshot()
  })

  it('serves a generated recipe a runner can resolve, and links it', async () => {
    const { files } = await run(PETSTORE)
    const recipe = recipeIn(files, 'scenario/onboarding.arazzo.json')
    expect(recipe.arazzo).toBe('1.1.0')
    expect(recipe.sourceDescriptions).toEqual([
      { name: 'openapi', url: `${SITE}tests/e2e/fixtures/e2e-api.json`, type: 'openapi' },
    ])
    expect(files.get('llms.txt')).toContain(`${SITE}scenario/onboarding.arazzo.json`)
  })

  it('copies a declared Arazzo document rather than regenerating it', async () => {
    const { files, warnings } = await run(THIRD_PARTY)
    expect(warnings).toEqual([])
    for (const id of ['create-then-read', 'list-pets']) {
      expect(files.has(`scenario/${id}.md`)).toBe(true)
      expect(files.has(`scenario/${id}.html`)).toBe(true)
      const recipe = recipeIn(files, `scenario/${id}.arazzo.json`)
      expect(recipe.info.title).toBe('Pet operations')
      expect(recipe.sourceDescriptions.map((source) => source.name)).toEqual([
        'petstore',
        'billing',
      ])
      expect(recipe.workflows.map((workflow) => workflow.workflowId)).toEqual([
        'create-then-read',
        'list-pets',
      ])
      expect(recipe.workflows[0].steps.at(-1)).toMatchObject({
        stepId: 'await-event',
        action: 'receive',
      })
    }
    expect(files.get('llms.txt')).toContain(`${SITE}scenario/list-pets.arazzo.json`)
  })

  it('publishes a recipe for a document the config carries itself', async () => {
    const { files, warnings } = await run({
      ...PETSTORE,
      scenarios: [{ id: 'carried', document: CARRIED }],
    })
    expect(warnings).toEqual([])
    expect(recipeIn(files, 'scenario/read-account.arazzo.json')).toEqual(CARRIED)
    expect(files.has('scenario/read-account.md')).toBe(true)
  })

  it('bakes no recipe it could not point at a published schema', async () => {
    const spec = JSON.parse(
      await readFile(fileURLToPath(new URL('tests/e2e/fixtures/e2e-api.json', BASE)), 'utf8'),
    )
    const { files, warnings } = await run({ ...PETSTORE, openapi: { spec } })
    expect(files.has('scenario/onboarding.md')).toBe(true)
    expect(files.has('scenario/onboarding.arazzo.json')).toBe(false)
    expect(warnings).toEqual([expect.stringContaining('no Arazzo recipe baked')])
    expect(files.get('llms.txt')).not.toContain('arazzo.json')
  })

  it('links only files it wrote', async () => {
    const { files } = await run(PETSTORE)
    const written = new Set(files.keys())
    for (const name of ['llms.txt', 'llms-full.txt', 'sitemap.xml', 'overview.html']) {
      const links = bakedLinks(files.get(name))
      expect(links.length, `${name} names nothing of the tree`).toBeGreaterThan(0)
      const dangling = links.filter((link) => !written.has(link))
      expect(dangling, `${name} points at files the bake did not write`).toEqual([])
    }
  })

  it('sends every snapshot back to its own route in the app', async () => {
    const { files } = await run(PETSTORE)
    expect(files.get('op/listPets.html')).toContain(`href="${SITE}#/op/listPets"`)
    expect(files.get('page/getting-started.html')).toContain(`href="${SITE}#/page/getting-started"`)
    expect(files.get('scenario/onboarding.html')).toContain(`href="${SITE}#/scenario/onboarding"`)
    expect(files.get('overview.html')).toContain(`href="${SITE}#/overview"`)
    expect(files.get('op/listPets.html')).toContain(
      `<link rel="canonical" href="${SITE}op/listPets.html">`,
    )
  })

  it('declares the covering llms.txt on every page it writes', async () => {
    const { files } = await run(PETSTORE)
    const link = `<link rel="describedby" href="${SITE}llms.txt">`
    for (const [path, content] of files) {
      if (!path.endsWith('.html')) continue
      expect(content, `${path} names no covering llms.txt`).toContain(link)
    }
  })

  it('nests every spec under its route prefix, root files excepted', async () => {
    const { files } = await run({
      openapi: {
        specs: [
          {
            id: 'main',
            url: '/tests/e2e/fixtures/e2e-api.json',
            scenarios: PETSTORE.scenarios,
          },
          { id: 'other', url: '/tests/e2e/fixtures/e2e-api-b.json' },
        ],
      },
    })
    const nested = paths(files).filter((path) => !path.startsWith('s/'))
    expect(nested).toEqual(['llms-full.txt', 'llms.txt', 'sitemap.xml'])
    expect(files.has('s/main/op/listPets.md')).toBe(true)
    expect(files.has('s/other/op/listInvoices.md')).toBe(true)
    expect(files.has('s/main/scenario/onboarding.arazzo.json')).toBe(true)
    expect(files.get('llms.txt')).toContain(`${SITE}s/other/op/listInvoices.md`)
    expect(files.get('s/main/op/listPets.html')).toContain(`href="${SITE}#/s/main/op/listPets"`)
    expect(files.get('s/other/op/listInvoices.html')).toContain(
      `<link rel="describedby" href="${SITE}llms.txt">`,
    )
  })

  it('refuses to publish a documentation that asks not to be indexed', async () => {
    await expect(run({ ...PETSTORE, seo: { index: false } })).rejects.toThrow(/index: false/)
  })

  it('reports what it could not read instead of emitting an empty page', async () => {
    const { files, warnings } = await run({
      ...PETSTORE,
      docsPages: [
        ...PETSTORE.docsPages,
        { title: 'Gone', url: '/tests/e2e/fixtures/nowhere.md', slug: 'gone' },
        { title: 'Hosted', contentId: 'prose', slug: 'hosted' },
      ],
    })
    expect(warnings).toHaveLength(2)
    expect(files.has('page/gone.md')).toBe(false)
    expect(files.has('page/hosted.md')).toBe(false)
    expect(files.get('llms.txt')).not.toContain('page/gone')
    expect(files.get('sitemap.xml')).not.toContain('page/hosted')
  })

  it('takes the snapshots chrome from the selected catalog', async () => {
    const { files } = await run(PETSTORE, { language: 'fr' })
    expect(files.get('op/listPets.html')).toContain('<html lang="fr">')
    expect(files.get('op/listPets.html')).toContain('Ouvrir dans la documentation interactive')
    expect(files.get('overview.html')).toContain('<title>Schéma OpenAPI — E2E Test API</title>')
  })

  it('writes the tree to disk from the command line', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'apiglow-bake-'))
    const config = join(dir, 'apidoc.config.json')
    const schema = relative(dir, fileURLToPath(new URL('tests/e2e/fixtures/e2e-api.json', BASE)))
    await writeFile(config, JSON.stringify({ openapi: { url: schema } }), 'utf8')
    const out = join(dir, 'public')

    const { stdout, code } = await cli([
      'bake',
      '--config',
      config,
      '--site-url',
      SITE,
      '--out',
      out,
    ])

    expect(code).toBeUndefined()
    expect(stdout).toMatch(/^Baked \d+ files into /m)
    expect(await readFile(join(out, 'op', 'listPets.html'), 'utf8')).toContain(
      '<title>List all pets — E2E Test API</title>',
    )
  })

  it("reads overlays from the config's directory, and says when one fails", async () => {
    const dir = await mkdtemp(join(tmpdir(), 'apiglow-bake-'))
    const config = join(dir, 'apidoc.config.json')
    const fixture = (name) =>
      relative(dir, fileURLToPath(new URL(`tests/e2e/fixtures/${name}`, BASE)))
    await writeFile(
      config,
      JSON.stringify({
        openapi: {
          url: fixture('e2e-api-overlay.json'),
          overlays: [fixture('e2e-overlay.yaml'), 'missing-overlay.yaml'],
        },
      }),
      'utf8',
    )
    const out = join(dir, 'public')

    const { stdout } = await cli(['bake', '--config', config, '--site-url', SITE, '--out', out])

    expect(await readFile(join(out, 'op', 'listThings.md'), 'utf8')).toContain('List widgets')
    await expect(readFile(join(out, 'op', 'deleteThing.md'), 'utf8')).rejects.toThrow(/ENOENT/)
    expect(stdout).toMatch(
      /^warning: spec "default": overlay — file:.*missing-overlay\.yaml could not be loaded\.$/m,
    )
  })

  it('says what it needs rather than baking half a site', async () => {
    const missing = await cli(['bake', '--site-url', SITE, '--out', 'public'])
    expect(missing.code).toBe(2)
    expect(missing.stderr).toMatch(/^apiglow bake: --config is required/)

    const unreadable = await cli([
      'bake',
      '--config',
      'nowhere.json',
      '--site-url',
      SITE,
      '--out',
      'x',
    ])
    expect(unreadable.code).toBe(2)
    expect(unreadable.stderr).toMatch(/could not be read/)
  })
})
