import { execFile } from 'node:child_process'
import { copyFile, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { expect, test } from '@playwright/test'

const run = promisify(execFile)
const repo = fileURLToPath(new URL('../../', import.meta.url))
const CLI = join(repo, 'dist/cli.js')
const pkg = JSON.parse(await readFile(join(repo, 'package.json'), 'utf8'))

// One tree per worker: under `fullyParallel`, a bake would wipe a directory another worker is
// reading.
let out = ''
let site = ''
const origin = () => test.info().project.use.baseURL

test.beforeAll(async () => {
  const dir = `tests/e2e/baked/w${test.info().parallelIndex}`
  out = join(repo, dir)
  site = `${origin()}/${dir}/app.html`

  await rm(out, { recursive: true, force: true })
  await mkdir(out, { recursive: true })
  await copyFile(join(repo, 'tests/e2e/fixtures/app.html'), join(out, 'app.html'))

  const config = join(out, 'apidoc.config.json')
  await writeFile(config, await hostPageConfig(), 'utf8')
  const { stdout } = await run('node', [
    CLI,
    'bake',
    '--config',
    config,
    '--site-url',
    site,
    '--out',
    out,
  ])
  expect(stdout).not.toContain('warning:')
})

async function hostPageConfig() {
  const host = await readFile(join(repo, 'tests/e2e/fixtures/app.html'), 'utf8')
  const inline = /<script id="api-doc-config"[^>]*>([\s\S]*?)<\/script>/.exec(host)[1]
  return inline.replaceAll('"/tests/', `"${origin()}/tests/`)
}

test.describe('a snapshot with JavaScript disabled', () => {
  test.use({ javaScriptEnabled: false })

  test('carries the endpoint documentation a crawler came for', async ({ page, request }) => {
    const response = await page.goto(`${site.replace('app.html', '')}op/listPets.html`)
    expect(response.status()).toBe(200)

    await expect(page).toHaveTitle('List all pets — E2E Test API')
    await expect(page.getByRole('heading', { name: 'List all pets' })).toBeVisible()
    await expect(page.getByText('Returns the pets, optionally filtered by status.')).toBeVisible()
    await expect(page.getByText('GET https://api.e2e.test/v1/pets')).toBeVisible()
    await expect(page.locator('head meta[name="description"]')).toHaveAttribute(
      'content',
      'Returns the pets, optionally filtered by status.',
    )
    await expect(page.locator('script:not([type="application/ld+json"])')).toHaveCount(0)

    await expect(page.locator('head link[rel="canonical"]')).toHaveAttribute('href', page.url())

    const markdown = await page.locator('head link[rel="alternate"]').getAttribute('href')
    const mirror = await request.get(markdown)
    expect(mirror.status()).toBe(200)
    expect(await mirror.text()).toContain('Returns the pets, optionally filtered by **status**.')
  })

  test('is one link away from the interactive documentation', async ({ page }) => {
    await page.goto(`${site.replace('app.html', '')}page/getting-started.html`)
    await expect(page.locator('.snapshot-open a')).toHaveAttribute(
      'href',
      `${site}#/page/getting-started`,
    )
  })
})

test('hands the reader back to the app it was baked from', async ({ page }) => {
  await page.goto(`${site.replace('app.html', '')}op/listPets.html`)
  await page.locator('.snapshot-open a').click()

  await expect(page.locator('api-nav a[data-op-id]').first()).toBeAttached()
  await expect(page).toHaveTitle('List all pets — E2E Test API')
})

test('ships in the package as the apiglow bin', async ({ request }) => {
  const cdn = `/npm/${pkg.name}@${pkg.version}/`
  const manifest = await (await request.get(`${cdn}package.json`)).json()
  expect(manifest.bin).toEqual({ apiglow: 'dist/cli.js' })

  const cli = await request.get(`${cdn}${manifest.bin.apiglow}`)
  expect(cli.status()).toBe(200)
  expect(await cli.text()).toMatch(/^#!\/usr\/bin\/env node\n/)
})

test('runs when invoked through the symlink npm installs', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'apiglow-bin-'))
  const link = join(dir, 'apiglow')
  await symlink(CLI, link)
  const { stdout } = await run('node', [link, 'bake', '--help'])
  expect(stdout).toMatch(/^Usage: apiglow bake /)
  await rm(dir, { recursive: true, force: true })
})

test('publishes French pages from the catalogs shipped next to it', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'apiglow-bake-fr-'))
  await run('node', [
    CLI,
    'bake',
    '--config',
    join(out, 'apidoc.config.json'),
    '--site-url',
    site,
    '--out',
    dir,
    '--language',
    'fr',
  ])

  const snapshot = await readFile(join(dir, 'op/listPets.html'), 'utf8')
  expect(snapshot).toContain('<html lang="fr">')
  expect(snapshot).toContain('Ouvrir dans la documentation interactive')
  await rm(dir, { recursive: true, force: true })
})
