import { describe, expect, it } from 'vitest'
import { toLlmsFullText } from '../src/export/llms-full.js'
import { bakedUrls } from '../src/export/site-layout.js'
import { normalizeScenario } from '../src/scenarios/model.js'

const model = {
  sourceVersion: '3.1.0',
  info: {
    title: 'Petstore',
    version: '2.0.0',
    description: 'A sample API.\n\nManage your pets.',
  },
  operations: [
    {
      id: 'listPets',
      method: 'get',
      path: '/pets',
      summary: 'List pets',
      parameters: [
        {
          name: 'limit',
          in: 'query',
          required: false,
          schema: { kind: 'primitive', type: 'integer', maximum: 100 },
        },
      ],
      requestBody: null,
      responses: [
        {
          status: '200',
          description: 'A list of pets',
          headers: [],
          contents: [
            {
              mediaType: 'application/json',
              schema: {
                kind: 'array',
                items: {
                  kind: 'object',
                  properties: [
                    { name: 'id', required: true, schema: { kind: 'primitive', type: 'integer' } },
                  ],
                },
              },
              examples: [],
            },
          ],
        },
      ],
    },
    {
      id: 'delete-pets-petid',
      method: 'delete',
      path: '/pets/{petId}',
      summary: '',
      parameters: [
        {
          name: 'petId',
          in: 'path',
          required: true,
          schema: { kind: 'primitive', type: 'integer' },
        },
      ],
      requestBody: null,
      responses: [{ status: '204', description: 'Deleted', headers: [], contents: [] }],
    },
  ],
}

const DECLARED_ARAZZO = {
  arazzo: '1.1.0',
  info: { title: 'Cleanup', version: '3.2.0' },
  sourceDescriptions: [
    { name: 'petstore', url: 'https://ci.example.com/spec.yaml', type: 'openapi' },
  ],
  workflows: [
    {
      workflowId: 'cleanup',
      steps: [
        {
          stepId: 'drop',
          operationId: 'delete-pets-petid',
          parameters: [{ name: 'petId', in: 'path', value: '$inputs.petId' }],
        },
      ],
    },
  ],
}

const scenarios = [
  {
    id: 'adopt',
    title: 'Adopt a pet',
    scenario: normalizeScenario({
      name: 'Adopt a pet',
      steps: [
        {
          id: 'step-list',
          opId: 'listPets',
          note: 'Find one that is still available.',
          request: { query: { limit: '{{pageSize}}' } },
          extract: [{ name: 'petId', source: 'body', pointer: '/0/id' }],
        },
      ],
    }).scenario,
    arazzo: null,
  },
  {
    id: 'cleanup',
    title: 'Cleanup — Remove a pet',
    scenario: normalizeScenario({
      name: 'Remove a pet',
      steps: [
        { id: 'step-drop', opId: 'delete-pets-petid', request: { path: { petId: '{{petId}}' } } },
      ],
    }).scenario,
    arazzo: DECLARED_ARAZZO,
  },
]

describe('llms-full.txt export', () => {
  it('concatenates info, pages, workflows and operations with separators', () => {
    expect(
      toLlmsFullText(model, {
        baseUrl: 'https://api.example.com/v1/',
        pages: [{ title: 'Guides', content: '# Getting started\n\nRead this first.\n' }],
        scenarios,
        specUrl: 'https://api.example.com/openapi.json',
      }),
    ).toMatchSnapshot()
  })

  it('places the workflows after the pages and before the operations', () => {
    const out = toLlmsFullText(model, {
      pages: [{ title: 'Guides', content: '# Getting started\n' }],
      scenarios,
      specUrl: 'https://api.example.com/openapi.json',
    })
    expect(out.indexOf('# Page: Guides')).toBeLessThan(out.indexOf('# Workflow: Adopt a pet'))
    expect(out.indexOf('# Workflow: Adopt a pet')).toBeLessThan(out.indexOf('# List pets'))
  })

  it('generates no recipe without a schema URL, and publishes a declared one anyway', () => {
    const out = toLlmsFullText(model, { scenarios })
    expect(out).toContain('# Workflow: Adopt a pet')
    expect(out).not.toContain('"$inputs.pageSize"')
    expect(out).toContain('"url": "https://ci.example.com/spec.yaml"')
    expect(out.match(/## Arazzo recipe/g)).toHaveLength(1)
  })

  it('serializes a declared Arazzo document as JSON, as it stands', () => {
    const out = toLlmsFullText(model, { scenarios: [scenarios[1]] })
    expect(out).toContain(JSON.stringify(DECLARED_ARAZZO, null, 2))
  })

  it('stays valid without pages or base URL', () => {
    const out = toLlmsFullText(model)
    expect(out).toContain('# Petstore')
    expect(out).not.toContain('Base URL')
    expect(out).not.toContain('# Page:')
    expect(out).not.toContain('# Workflow:')
    expect(out.trim().endsWith('```')).toBe(false)
  })

  it('names the page each section was baked to, when there is one', () => {
    const urls = bakedUrls('https://docs.example.com/api/index.html', { ext: 'html' })
    const out = toLlmsFullText(model, {
      pages: [{ slug: 'getting-started', title: 'Guides', content: '# Getting started\n' }],
      scenarios,
      urls,
    })
    expect(out).toContain(
      '# Page: Guides\n\nSource: https://docs.example.com/api/page/getting-started.html',
    )
    expect(out).toContain(
      '# Workflow: Adopt a pet\n\nSource: https://docs.example.com/api/scenario/adopt.html',
    )
    expect(out).toContain('# List pets\n\nSource: https://docs.example.com/api/op/listPets.html')
    expect(toLlmsFullText(model, { scenarios })).not.toContain('Source:')
  })

  it('adds webhooks after the operations', () => {
    const withWebhook = {
      ...model,
      webhooks: [
        {
          id: 'webhook-post-petadopted',
          kind: 'webhook',
          name: 'petAdopted',
          method: 'post',
          path: 'petAdopted',
          summary: 'Pet adopted',
          parameters: [],
          requestBody: null,
          responses: [],
        },
      ],
    }
    const out = toLlmsFullText(withWebhook)
    expect(out).toContain('# Webhook: Pet adopted')
    expect(out.indexOf('# Webhook:')).toBeGreaterThan(out.indexOf('/pets/{petId}'))
  })

  it('names a server by its 3.2 name, next to its description', () => {
    const out = toLlmsFullText({
      ...model,
      servers: [
        { name: 'prod', url: 'https://api.example.com', description: 'Production' },
        { name: 'sandbox', url: 'https://sandbox.example.com' },
      ],
    })
    expect(out).toContain('- https://api.example.com — prod: Production')
    expect(out).toContain('- https://sandbox.example.com — sandbox')
  })
})
