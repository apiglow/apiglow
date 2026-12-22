import { slugify } from '../openapi/model.js'

const NODE = {
  version: '22',
  image: 'node:22',
  install: [],
  action: 'actions/setup-node@v4',
  versionKey: 'node-version',
}
const PYTHON = {
  version: '3.12',
  image: 'python:3.12',
  install: ['pip install arazzo-runner'],
  action: 'actions/setup-python@v5',
  versionKey: 'python-version',
}

export const CI_RUNNERS = [
  {
    id: 'redocly-respect',
    name: 'Redocly Respect',
    docs: 'https://redocly.com/docs/respect/commands/respect',
    arazzo: '1.0.1',
    runtime: NODE,
    command: ({ file, workflowId, inputs }) => [
      `npx @redocly/cli@latest respect ${file}`,
      ...(workflowId ? [`--workflow ${workflowId}`] : []),
      ...inputs.map(({ input, env }) => `--input ${input}="$${env}"`),
    ],
  },
  {
    id: 'arazzo-runner',
    name: 'Arazzo Runner',
    docs: 'https://docs.jentic.com/getting-started/arazzo-runner/',
    arazzo: '',
    runtime: PYTHON,
    command: ({ file, workflowId, inputs }) => [
      `arazzo-runner execute-workflow ${file}`,
      ...(workflowId ? [`--workflow-id ${workflowId}`] : []),
      // Double quotes outside: the shell must expand the variables inside the JSON.
      ...(inputs.length
        ? [
            `--inputs "{${inputs.map(({ input, env }) => `\\"${input}\\": \\"$${env}\\"`).join(', ')}}"`,
          ]
        : []),
    ],
  },
]

export const CI_PLATFORMS = ['github', 'gitlab']

const CONSTRUCT_SINCE = { selectorOutputs: '1.1.0' }

function compareVersions(a, b) {
  const parts = (value) =>
    String(value ?? '')
      .split('.')
      .map(Number)
  const [left, right] = [parts(a), parts(b)]
  for (let i = 0; i < Math.max(left.length, right.length); i += 1) {
    const diff = (left[i] || 0) - (right[i] || 0)
    if (diff) return diff
  }
  return 0
}

function constructsUsed(document) {
  const used = new Set()
  const scan = (outputs) => {
    for (const value of Object.values(outputs ?? {})) {
      if (value && typeof value === 'object') used.add('selectorOutputs')
    }
  }
  for (const workflow of document?.workflows ?? []) {
    scan(workflow.outputs)
    for (const step of workflow.steps ?? []) scan(step.outputs)
  }
  return [...used]
}

function selectWorkflow(document, scenarioId) {
  const workflows = document?.workflows ?? []
  if (!workflows.length) return { workflow: null, guessed: false }
  const id = String(scenarioId ?? '')
  const match = workflows.find(
    (workflow) => workflow.workflowId === id || id.endsWith(`.${workflow.workflowId}`),
  )
  if (match) return { workflow: match, guessed: false }
  return { workflow: workflows[0], guessed: workflows.length > 1 }
}

function requiredInputs(workflow) {
  const schema = workflow?.inputs
  if (Array.isArray(schema?.required)) return schema.required.map(String)
  return Object.entries(schema?.properties ?? {})
    .filter(([, property]) => property?.default === undefined)
    .map(([name]) => name)
}

function secretNames(inputs) {
  const used = new Set()
  return inputs.map((input) => {
    const base =
      String(input)
        .replace(/[^A-Za-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .toUpperCase() || 'INPUT'
    const prefixed = /^\d/.test(base) ? `INPUT_${base}` : base
    let env = prefixed
    for (let n = 2; used.has(env); n += 1) env = `${prefixed}_${n}`
    used.add(env)
    return { input, env }
  })
}

function yamlText(value) {
  const text = String(value ?? '')
  if (/^[A-Za-z0-9][A-Za-z0-9 _./-]*$/.test(text)) return text
  return `'${text.replaceAll("'", "''")}'`
}

function fetchedName(url) {
  return /\.ya?ml($|[?#])/i.test(String(url)) ? 'scenario.arazzo.yaml' : 'scenario.arazzo.json'
}

function githubSnippet({ runner, jobName, slug, file, command, secrets, url, documentFile }) {
  const lines = [
    `# ${file}`,
    `name: ${yamlText(jobName)}`,
    'on:',
    '  workflow_dispatch:',
    '  schedule:',
    "    - cron: '0 6 * * *'",
    'jobs:',
    `  ${slug}:`,
    '    runs-on: ubuntu-latest',
    '    steps:',
  ]
  if (!url) lines.push('      - uses: actions/checkout@v4')
  lines.push(
    `      - uses: ${runner.runtime.action}`,
    '        with:',
    `          ${runner.runtime.versionKey}: '${runner.runtime.version}'`,
  )
  if (url) {
    lines.push(
      '      - name: Fetch the workflow document',
      `        run: curl -fsSL ${yamlText(url)} -o ${documentFile}`,
    )
  }
  for (const install of runner.runtime.install) lines.push(`      - run: ${install}`)
  lines.push('      - name: Run the workflow', '        run: |')
  command.forEach((chunk, index) => {
    const continued = index < command.length - 1 ? ' \\' : ''
    lines.push(`${index === 0 ? '          ' : '            '}${chunk}${continued}`)
  })
  if (secrets.length) {
    lines.push('        env:')
    for (const { env } of secrets) lines.push(`          ${env}: \${{ secrets.${env} }}`)
  }
  return `${lines.join('\n')}\n`
}

function gitlabSnippet({ runner, slug, file, command, secrets, url, documentFile }) {
  const lines = [`# ${file}`]
  if (secrets.length) {
    lines.push(
      '# Define these as masked CI/CD variables (Settings → CI/CD → Variables):',
      ...secrets.map(({ env }) => `#   ${env}`),
    )
  }
  lines.push(
    '# Run it on a schedule from CI/CD → Schedules.',
    `${slug}:`,
    `  image: ${runner.runtime.image}`,
    '  script:',
  )
  if (url) lines.push(`    - curl -fsSL ${yamlText(url)} -o ${documentFile}`)
  for (const install of runner.runtime.install) lines.push(`    - ${install}`)
  // Joined on one line: a plain YAML sequence item has no backslash continuation.
  lines.push(`    - ${command.join(' ')}`)
  return `${lines.join('\n')}\n`
}

export function toCiSnippet(
  document,
  {
    runnerId = '',
    platform = CI_PLATFORMS[0],
    name = '',
    scenarioId = '',
    url = '',
    authored = false,
  } = {},
) {
  const runner = CI_RUNNERS.find((candidate) => candidate.id === runnerId) ?? CI_RUNNERS[0]
  const slug = slugify(name) || slugify(scenarioId) || 'scenario'
  // A GitHub job id must start with a letter or `_`.
  const jobId = /^[A-Za-z_]/.test(slug) ? slug : `run-${slug}`
  const documentPath = `arazzo/${slug}.arazzo.json`
  const documentFile = url ? fetchedName(url) : documentPath
  const { workflow, guessed } = selectWorkflow(document, scenarioId)
  const secrets = secretNames(requiredInputs(workflow))
  const command = runner.command({
    file: documentFile,
    workflowId: workflow?.workflowId ?? '',
    inputs: secrets,
  })

  const warnings = []
  if (!runner.arazzo) warnings.push({ code: 'versionUnstated', runner: runner.name })
  else if (compareVersions(document.arazzo, runner.arazzo) > 0) {
    warnings.push({
      code: 'version',
      runner: runner.name,
      supported: runner.arazzo,
      document: document.arazzo,
    })
    for (const construct of constructsUsed(document)) {
      if (compareVersions(CONSTRUCT_SINCE[construct], runner.arazzo) > 0)
        warnings.push({ code: 'construct', construct, runner: runner.name })
    }
  }
  if (guessed) warnings.push({ code: 'workflowGuessed', workflowId: workflow.workflowId })
  if (authored) warnings.push({ code: 'authored' })

  const file = platform === 'gitlab' ? '.gitlab-ci.yml' : `.github/workflows/${slug}.yml`
  const build = platform === 'gitlab' ? gitlabSnippet : githubSnippet
  return {
    snippet: build({
      runner,
      jobName: name || slug,
      slug: jobId,
      file,
      command,
      secrets,
      url,
      documentFile,
    }),
    file,
    documentPath,
    secrets,
    warnings,
    workflowId: workflow?.workflowId ?? '',
  }
}
