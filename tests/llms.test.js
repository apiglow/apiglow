import { beforeEach, describe, expect, it } from 'vitest'
import { toLlmsText } from '../src/export/llms.js'
import { bakedUrls } from '../src/export/site-layout.js'
import { setRouteSpecId } from '../src/router.js'
import { normalizeScenario } from '../src/scenarios/model.js'

const model = {
  sourceVersion: '3.1.0',
  info: {
    title: 'Petstore',
    version: '2.0.0',
    description: 'A sample API.\n\nManage your pets.',
    termsOfService: 'https://example.com/terms',
    license: { name: 'MIT', url: 'https://opensource.org/licenses/MIT' },
  },
  externalDocs: { url: 'https://example.com/guides', description: 'The integration guide' },
  operations: [
    { id: 'listPets', method: 'get', path: '/pets', summary: 'List pets', tags: ['pets'] },
    { id: 'createPet', method: 'post', path: '/pets', summary: 'Create a pet', tags: ['pets'] },
    {
      id: 'legacySearch',
      method: 'get',
      path: '/search',
      summary: 'Search everything',
      deprecated: true,
      tags: ['search'],
    },
    { id: 'ping', method: 'get', path: '/ping', description: 'Liveness probe.', tags: [] },
  ],
  groups: [
    { tag: 'pets', operationIds: ['listPets', 'createPet'] },
    { tag: 'search', operationIds: ['legacySearch'] },
    { tag: null, operationIds: ['ping'] },
  ],
  webhooks: [
    {
      id: 'webhook-post-petadopted',
      kind: 'webhook',
      name: 'petAdopted',
      method: 'post',
      summary: 'Pet adopted',
    },
  ],
  securitySchemes: [
    { name: 'bearerAuth', type: 'http', scheme: 'bearer' },
    { name: 'apiKeyAuth', type: 'apiKey', in: 'header', paramName: 'X-Api-Key' },
  ],
}

const scenario = (name, steps) => normalizeScenario({ name, steps }).scenario

const scenarios = [
  {
    id: 'create-pet',
    title: 'Create a pet',
    scenario: scenario('Create a pet', [
      {
        opId: 'createPet',
        request: { headers: [{ name: 'X-Api-Key', value: '{{auth.apiKey}}' }] },
        extract: [{ name: 'petId', source: 'body', pointer: '/id' }],
      },
      { opId: 'listPets', request: { query: { owner: '{{ownerId}}', pet: '{{petId}}' } } },
    ]),
    recipeUrl: '',
  },
  {
    id: 'find-a-pet',
    title: 'Find a pet',
    scenario: scenario('Find a pet', [
      { opId: 'legacySearch', request: { query: { q: '{{term}}' } } },
    ]),
    recipeUrl: 'https://docs.example.com/workflows/search.arazzo.yaml',
  },
]

const options = {
  docsUrl: 'https://docs.example.com/api/index.html',
  baseUrl: 'https://api.example.com/v1/',
  specUrl: 'https://api.example.com/openapi.json',
  scenarios,
  outline: [
    { kind: 'page', slug: 'getting-started', title: 'Getting started' },
    {
      kind: 'group',
      title: 'Concepts',
      entries: [
        { kind: 'page', slug: 'pagination', title: 'Pagination' },
        { kind: 'link', title: 'Status page', href: 'https://status.example.com' },
      ],
    },
    { kind: 'link', title: 'GitHub', href: 'https://github.com/acme/api' },
  ],
}

describe('llms.txt export', () => {
  beforeEach(() => setRouteSpecId(null))

  it('lays out the index: summary, guides, groups, webhooks, reference', () => {
    expect(toLlmsText(model, options)).toMatchSnapshot()
  })

  it('gives a nav group its own section and sends external links to Optional', () => {
    const text = toLlmsText(model, options)
    expect(text).toContain('## Concepts\n\n- [Pagination]')
    expect(text.indexOf('## Optional')).toBeLessThan(text.indexOf('[GitHub]'))
    expect(text.indexOf('## Optional')).toBeLessThan(text.indexOf('[Status page]'))
  })

  it('merges sections that would carry the same heading', () => {
    const outline = [
      { kind: 'page', slug: 'intro', title: 'Intro' },
      { kind: 'group', title: 'Guides', entries: [{ kind: 'page', slug: 'p', title: 'P' }] },
    ]
    const text = toLlmsText(model, { ...options, outline })
    expect(text.match(/^## Guides$/gm)).toHaveLength(1)
    expect(text).toContain('- [Intro]')
    expect(text).toContain('- [P]')
  })

  it('prints the trailing docs zone below the endpoints', () => {
    const outline = [
      { kind: 'page', slug: 'intro', title: 'Intro' },
      { kind: 'page', slug: 'support', title: 'Support', nav: 'bottom' },
      {
        kind: 'group',
        title: 'Legal',
        nav: 'bottom',
        entries: [
          { kind: 'page', slug: 'terms', title: 'Terms' },
          { kind: 'link', title: 'Trust center', href: 'https://trust.example.com' },
        ],
      },
    ]
    const text = toLlmsText(model, { ...options, outline })
    expect(text.indexOf('## Guides')).toBeLessThan(text.indexOf('## pets'))
    expect(text.indexOf('## Webhooks')).toBeLessThan(text.indexOf('## Resources'))
    expect(text).toContain('## Resources\n\n- [Support]')
    expect(text.indexOf('## Webhooks')).toBeLessThan(text.indexOf('## Legal'))
    expect(text.indexOf('## Optional')).toBeLessThan(text.indexOf('[Trust center]'))
  })

  it('puts the workflows between the guides and the endpoints', () => {
    const text = toLlmsText(model, options)
    expect(text.indexOf('## Guides')).toBeLessThan(text.indexOf('## Workflows'))
    expect(text.indexOf('## Workflows')).toBeLessThan(text.indexOf('## pets'))
    expect(text).not.toContain('## Scenarios')
  })

  it('counts the steps and what the reader has to provide for them', () => {
    expect(toLlmsText(model, options)).toContain(
      '- [Create a pet](https://docs.example.com/api/index.html#/scenario/create-pet): 2 steps, 2 inputs\n',
    )
  })

  it('links the recipe the host serves, and invents none for the others', () => {
    const text = toLlmsText(model, options)
    expect(text).toContain(
      '- [Find a pet](https://docs.example.com/api/index.html#/scenario/find-a-pet): 1 step, 1 input — the [Arazzo recipe](https://docs.example.com/workflows/search.arazzo.yaml) runs it unchanged in CI.',
    )
    expect(text).not.toContain('create-pet.arazzo')
  })

  it('has no Workflows section at all when no scenario is declared', () => {
    expect(toLlmsText(model, { ...options, scenarios: [] })).not.toContain('## Workflows')
  })

  it('carries the multi-spec prefix into a workflow link too', () => {
    setRouteSpecId('v2')
    expect(toLlmsText(model, options)).toContain(
      'https://docs.example.com/api/index.html#/s/v2/scenario/create-pet',
    )
  })

  it('links the served mirrors when the install is baked', () => {
    setRouteSpecId('v2')
    const text = toLlmsText(model, {
      ...options,
      urls: bakedUrls(options.docsUrl, { specId: 'v2' }),
    })
    expect(text).toContain('(https://docs.example.com/api/s/v2/op/listPets.md)')
    expect(text).toContain('(https://docs.example.com/api/s/v2/page/pagination.md)')
    expect(text).toContain('(https://docs.example.com/api/s/v2/scenario/create-pet.md)')
    expect(text).not.toContain('#/op/')
    expect(text).toContain('(https://status.example.com)')
    expect(text).toContain('(https://docs.example.com/workflows/search.arazzo.yaml)')
    expect(text).toContain('(https://api.example.com/openapi.json)')
  })

  it('derives llms-full.txt from the host page when no URL is given', () => {
    expect(toLlmsText(model, options)).toContain(
      '- [Full documentation (llms-full.txt)](https://docs.example.com/api/llms-full.txt)',
    )
    expect(
      toLlmsText(model, { ...options, fullUrl: 'https://cdn.example.com/llms-full.txt' }),
    ).toContain('(https://cdn.example.com/llms-full.txt)')
  })

  it('falls back to the first paragraph of the description as summary', () => {
    expect(toLlmsText(model, options)).toContain('> A sample API.')
    const withSummary = { ...model, info: { ...model.info, summary: 'Everything pet-related.' } }
    expect(toLlmsText(withSummary, options)).toContain('> Everything pet-related.')
  })

  it('marks a deprecated operation and labels the untagged group', () => {
    const out = toLlmsText(model, options)
    expect(out).toContain(
      '- [GET /search](https://docs.example.com/api/index.html#/op/legacySearch): (deprecated) Search everything',
    )
    expect(out).toContain('## Other operations')
    expect(out).toContain(
      '- [GET /ping](https://docs.example.com/api/index.html#/op/ping): Liveness probe.',
    )
  })

  it('carries the multi-spec prefix into every link', () => {
    setRouteSpecId('v2')
    expect(toLlmsText(model, options)).toContain(
      'https://docs.example.com/api/index.html#/s/v2/op/listPets',
    )
  })

  it('strips the reader current route from the link base', () => {
    const out = toLlmsText(model, {
      ...options,
      docsUrl: 'https://docs.example.com/api/index.html#/op/ping',
    })
    expect(out).toContain('(https://docs.example.com/api/index.html#/op/listPets)')
  })

  it('names the authentication schemes in one line', () => {
    expect(toLlmsText(model, options)).toContain(
      'Authentication: bearerAuth: http/bearer, apiKeyAuth: apiKey.',
    )
  })

  it('says the spec link is not what the rest of the file describes, when overlays apply', () => {
    const out = toLlmsText(model, { ...options, overlays: 2 })
    expect(out).toContain(
      '- [OpenAPI specification](https://api.example.com/openapi.json): the machine-readable contract as published — this documentation renders it through 2 overlay(s) the file does not carry',
    )
  })

  it('says the spec link declares what the index does not list, when operations are hidden', () => {
    const out = toLlmsText({ ...model, hiddenOperations: 3 }, options)
    expect(out).toContain(
      'the machine-readable contract as published — it declares 3 operation(s) this documentation does not list',
    )
  })

  it('states both gaps when the page both patches and hides', () => {
    const out = toLlmsText({ ...model, hiddenOperations: 3 }, { ...options, overlays: 2 })
    expect(out).toContain(
      'through 2 overlay(s) the file does not carry; it declares 3 operation(s)',
    )
  })

  it('leaves the spec link unqualified when nothing stands between it and the index', () => {
    expect(toLlmsText(model, options)).toContain(
      '- [OpenAPI specification](https://api.example.com/openapi.json): the machine-readable contract\n',
    )
  })

  it('omits what the document does not declare', () => {
    const bare = {
      sourceVersion: '3.0.3',
      info: { title: 'Bare', version: '' },
      operations: [],
      groups: [],
      webhooks: [],
    }
    const out = toLlmsText(bare, {})
    expect(out).toContain('# Bare')
    expect(out).not.toContain('Version ')
    expect(out).not.toContain('Base URL')
    expect(out).not.toContain('## Optional')
    expect(out).not.toContain('Authentication:')
    expect(out).not.toContain('OpenAPI specification')
    expect(out).not.toContain('## Guides')
  })
})
