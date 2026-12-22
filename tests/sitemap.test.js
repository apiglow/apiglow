import { describe, expect, it } from 'vitest'
import { bakedPath, bakedUrl, bakedUrls, fileSlug, siteRoot } from '../src/export/site-layout.js'
import { toSitemap } from '../src/export/sitemap.js'

const model = {
  operations: [
    { id: 'listPets', method: 'get', path: '/pets' },
    { id: 'createPet', method: 'post', path: '/pets' },
  ],
  webhooks: [{ id: 'webhook-post-petadopted', kind: 'webhook', name: 'petAdopted' }],
}

const source = {
  model,
  pages: [{ slug: 'getting-started' }, { slug: 'pagination' }],
  scenarios: [{ id: 'create-pet' }],
}

const options = { siteUrl: 'https://docs.example.com/api/index.html' }

describe('sitemap.xml', () => {
  it('lists every baked page of the install', () => {
    expect(toSitemap([source], options)).toMatchSnapshot()
  })

  it('lists the HTML snapshots and not the Markdown mirrors', () => {
    expect(toSitemap([source], options)).not.toContain('.md<')
  })

  it('gives a webhook a page like any operation', () => {
    expect(toSitemap([source], options)).toContain(
      '<loc>https://docs.example.com/api/op/webhook-post-petadopted.html</loc>',
    )
  })

  it('covers every spec of a multi-spec install, nested under its own prefix', () => {
    const xml = toSitemap(
      [
        { ...source, specId: 'v1' },
        { model: { operations: [{ id: 'listPets' }] }, specId: 'v2' },
      ],
      options,
    )
    expect(xml).toContain('<loc>https://docs.example.com/api/s/v1/op/listPets.html</loc>')
    expect(xml).toContain('<loc>https://docs.example.com/api/s/v2/op/listPets.html</loc>')
    expect(xml).toContain('<loc>https://docs.example.com/api/s/v2/overview.html</loc>')
  })

  it('escapes what would close a tag from the inside', () => {
    const xml = toSitemap([{ model: { operations: [{ id: 'a&b' }] } }], options)
    expect(xml).toContain('a-b-')
    expect(xml).not.toContain('a&b')
  })
})

describe('baked layout', () => {
  it('roots the tree at the host page directory', () => {
    expect(siteRoot('https://docs.example.com/api/index.html')).toBe(
      'https://docs.example.com/api/',
    )
    expect(siteRoot('https://docs.example.com/')).toBe('https://docs.example.com/')
    expect(siteRoot('https://docs.example.com/api/index.html#/op/ping')).toBe(
      'https://docs.example.com/api/',
    )
  })

  it('leaves an id that was already a file name alone', () => {
    expect(fileSlug('listPets')).toBe('listPets')
    expect(fileSlug('pets.list_v2-3')).toBe('pets.list_v2-3')
    expect(bakedPath({ kind: 'op', id: 'listPets' })).toBe('op/listPets.html')
    expect(bakedPath({ kind: 'page', id: 'intro', specId: 'v2' }, 'md')).toBe('s/v2/page/intro.md')
  })

  it('keeps a free-form id inside the tree, and apart from its neighbours', () => {
    expect(fileSlug('../../etc/passwd')).not.toContain('/')
    expect(fileSlug('../../etc/passwd')).not.toContain('..')
    expect(fileSlug('pets/list')).not.toBe(fileSlug('pets-list'))
    expect(fileSlug('pets/list')).toBe(fileSlug('pets/list'))
  })

  it('maps a target to the file the bake serves for it', () => {
    const urls = bakedUrls('https://docs.example.com/api/index.html', { specId: 'v2' })
    expect(urls.op('listPets')).toBe('https://docs.example.com/api/s/v2/op/listPets.md')
    expect(urls.page('intro')).toBe('https://docs.example.com/api/s/v2/page/intro.md')
    expect(urls.scenario('create-pet')).toBe(
      'https://docs.example.com/api/s/v2/scenario/create-pet.md',
    )
    expect(bakedUrl('https://docs.example.com/api/index.html', { kind: 'overview' })).toBe(
      'https://docs.example.com/api/overview.html',
    )
  })
})
