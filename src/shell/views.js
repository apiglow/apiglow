import { downloadAction, downloadsBar } from '../components/download-action.js'
import { el, externalLink, icon, text } from '../components/dom.js'
import { setupBuilderCard } from '../components/env-setup-builder.js'
import { externalDocsLink } from '../components/external-docs.js'
import { CALLOUT_WARNING_SVG } from '../components/icons.js'
import { markdownBlock } from '../components/markdown.js'
import { mcpCard } from '../components/mcp-card.js'
import { mostUsedCard } from '../components/most-used-card.js'
import { securitySchemesCard } from '../components/auth-overview.js'
import { pinnedScenariosCard } from '../components/scenario-pinned.js'
import { specStats } from '../components/spec-stats.js'
import { searchTrigger } from '../components/search-palette.js'
import { serverAddress } from '../openapi/servers.js'
import { t } from '../i18n/index.js'
import { homeHash } from '../router.js'

export function loadingView() {
  return el(
    'div',
    'min-h-[60vh] flex items-center justify-center gap-3',
    el('span', 'loading loading-spinner loading-lg'),
    el('span', '', text(t('app.loading'))),
  )
}

export function errorView(message, details = [], { retry = false } = {}) {
  const reload = retry ? el('button', 'btn btn-sm self-start', text(t('error.reload'))) : null
  reload?.addEventListener('click', () => window.location.reload())
  if (reload) reload.type = 'button'
  const alert = el(
    'div',
    'rounded-box border border-error/40 bg-error/5 p-5 sm:p-6 flex flex-col gap-4',
    el(
      'div',
      'flex items-start gap-3',
      icon(CALLOUT_WARNING_SVG, 'contents text-error'),
      el('p', 'font-semibold min-w-0', text(message)),
    ),
    details.length
      ? el(
          'ul',
          'flex flex-col gap-1.5 ps-8 text-sm font-mono break-words',
          ...details.map((line) => el('li', '', text(line))),
        )
      : null,
    reload,
  )
  alert.setAttribute('role', 'alert')
  return el('div', 'max-w-2xl mx-auto mt-16 px-4', alert)
}

export function welcomeView(
  model,
  {
    llmsFullExport = null,
    llmsTextExport = null,
    mcp = null,
    specDownload = null,
    notify = null,
    logoUrl = null,
    scenarios = [],
    scenariosResolved = null,
    ops = new Map(),
    mostUsed = [],
    onBuildSetupLink = null,
    mcpState = {},
    onMcpState = () => {},
  } = {},
) {
  const wrap = el('div', 'max-w-3xl')
  let logo = null
  if (logoUrl) {
    logo = el('img', 'h-14 w-14 object-contain shrink-0')
    logo.src = logoUrl
    logo.alt = ''
  }
  wrap.append(
    el(
      'div',
      'flex items-center gap-4',
      logo,
      el(
        'div',
        'min-w-0',
        el('h1', 'text-3xl font-bold', text(model.info.title)),
        el(
          'p',
          'text-sm text-subtle mt-1 font-mono',
          text(`${model.info.version} — OpenAPI ${model.sourceVersion}`),
        ),
        model.info.summary ? el('p', 'text-base text-subtle mt-2', text(model.info.summary)) : null,
      ),
    ),
  )
  const meta = apiMetaLine(model.info, model.externalDocs)
  if (meta) wrap.append(meta)
  const stats = specStats([
    ['operations', model.operations.length],
    ['groups', model.groups.length],
    ['webhooks', model.webhooks.length || null],
    ['securitySchemes', model.securitySchemes.length],
  ])
  stats.classList.add('mt-4')
  wrap.append(stats)
  const actions = []
  if (specDownload) {
    actions.push(
      downloadAction({
        help: t('welcome.specHelp'),
        helpText: t('welcome.specText'),
        label: t('welcome.specDownload'),
        filename: specDownload.filename,
        load: specDownload.load,
        notes: specDownload.notes,
        onError: () => notify?.('error', t('welcome.specError')),
      }),
    )
  }
  if (llmsTextExport) {
    actions.push(
      downloadAction({
        help: t('welcome.llmsTxtHelp'),
        helpText: t('welcome.llmsTxtText'),
        label: t('welcome.llmsTxtDownload'),
        filename: 'llms.txt',
        load: llmsTextExport,
      }),
    )
  }
  if (llmsFullExport) {
    actions.push(
      downloadAction({
        help: t('welcome.llmsHelp'),
        helpText: t('welcome.llmsText'),
        label: t('welcome.llmsDownload'),
        filename: 'llms-full.txt',
        load: llmsFullExport,
      }),
    )
  }
  const downloads = downloadsBar(actions)
  if (downloads) wrap.append(downloads)
  const pinned = pinnedScenariosCard(scenarios, { ops, resolved: scenariosResolved })
  if (pinned) wrap.append(el('div', 'mt-4', pinned))
  const used = mostUsedCard(mostUsed, ops)
  if (used) wrap.append(el('div', 'mt-4', used))
  const auth = securitySchemesCard(model.securitySchemes)
  if (auth) wrap.append(el('div', 'mt-4', auth))
  const mcpBlock = mcp ? mcpCard({ ...mcp, state: mcpState, onState: onMcpState }) : null
  if (mcpBlock) wrap.append(el('div', 'mt-4', mcpBlock))
  if (onBuildSetupLink) wrap.append(el('div', 'mt-4', setupBuilderCard(onBuildSetupLink)))
  if (!model.operations.length && !model.webhooks.length) {
    const empty = el('div', 'alert alert-info mt-4', el('span', '', text(t('welcome.empty'))))
    empty.setAttribute('role', 'note')
    wrap.append(empty)
  }
  const description = markdownBlock(model.info.description)
  if (description) wrap.append(el('div', 'mt-6', description))
  if (model.servers.length) {
    wrap.append(el('h2', 'text-xl font-bold mt-8 mb-3', text(t('welcome.servers'))))
    for (const server of model.servers) {
      wrap.append(
        el(
          'div',
          'flex flex-wrap items-center gap-2 py-1',
          server.name ? el('span', 'text-sm font-semibold', text(server.name)) : null,
          el(
            'code',
            'font-mono text-sm bg-base-200 rounded px-2 py-0.5',
            text(serverAddress(server)),
          ),
          server.description ? el('span', 'text-sm text-subtle', text(server.description)) : null,
        ),
      )
    }
  }
  return wrap
}

function apiMetaLine(info, externalDocs) {
  const items = []
  const item = (label, value) => items.push(el('span', 'flex items-center gap-1', label, value))
  const dim = (label) => el('span', 'text-subtle', text(label))

  if (info.license) {
    const label = info.license.name ?? info.license.identifier
    const value = info.license.url
      ? externalLink('link link-hover', info.license.url, text(label))
      : el('span', '', text(label))
    if (info.license.identifier && info.license.identifier !== label) {
      value.append(el('span', 'font-mono text-subtle ms-1', text(info.license.identifier)))
    }
    item(dim(t('welcome.license')), value)
  }
  if (info.contact) {
    const href = info.contact.email ? `mailto:${info.contact.email}` : info.contact.url
    const label = info.contact.name ?? info.contact.email ?? info.contact.url
    item(
      dim(t('welcome.contact')),
      href ? externalLink('link link-hover', href, text(label)) : el('span', '', text(label)),
    )
  }
  if (info.termsOfService) {
    items.push(externalLink('link link-hover', info.termsOfService, text(t('welcome.terms'))))
  }
  const docs = externalDocsLink(externalDocs, 'link link-primary gap-1')
  if (docs) items.push(docs)
  if (!items.length) return null
  return el('div', 'flex flex-wrap items-center gap-x-5 gap-y-1 text-sm mt-4', ...items)
}

function schemaFilename(url) {
  try {
    const last = new URL(url).pathname.split('/').filter(Boolean).pop() ?? ''
    return /\.(json|ya?ml)$/i.test(last) ? last : 'openapi.json'
  } catch {
    return 'openapi.json'
  }
}

export function specDownloadNotes(model, overlays, { audit = false } = {}) {
  const notes = []
  if (overlays?.actions) {
    const key = overlays.user
      ? audit
        ? 'audit.specOverlaidUser'
        : 'welcome.specOverlaidUser'
      : audit
        ? 'audit.specOverlaid'
        : 'welcome.specOverlaid'
    notes.push(t(key, { count: overlays.count }))
  }
  if (!audit && model.hiddenOperations) {
    notes.push(t('welcome.specHidden', { count: model.hiddenOperations }))
  }
  return notes
}

export function specSourceDownload(activeSpec, schemaUrl) {
  const inline = activeSpec.spec
  if (inline != null) {
    return {
      filename: 'openapi.json',
      load: async () => (typeof inline === 'string' ? inline : JSON.stringify(inline, null, 2)),
    }
  }
  return {
    filename: schemaFilename(schemaUrl),
    load: async () => {
      const response = await fetch(schemaUrl)
      if (!response.ok) throw new Error(`HTTP ${response.status}: ${schemaUrl}`)
      return response.text()
    },
  }
}

export function notFoundView(message, onSearch) {
  const msg = el('p', 'text-subtle', text(message))
  msg.setAttribute('role', 'alert')
  const home = el('a', 'btn btn-primary btn-sm', text(t('notFound.home')))
  home.href = homeHash()
  const search = searchTrigger(onSearch, 'btn btn-ghost btn-sm gap-2')
  return el(
    'div',
    'max-w-2xl mx-auto mt-16 px-4 flex flex-col items-center text-center gap-3',
    el('h1', 'font-display text-heading', text(t('notFound.title'))),
    msg,
    el('div', 'flex flex-wrap items-center justify-center gap-2 mt-2', home, search),
  )
}

export function firstCallIntro(op, { hasAuth = false } = {}) {
  const steps = [
    t('firstCall.stepLanguage'),
    hasAuth ? t('firstCall.stepCredentials') : null,
    t('firstCall.stepSend'),
  ].filter(Boolean)
  const list = el('ol', 'flex flex-col gap-row mt-block')
  steps.forEach((step, i) => {
    list.append(
      el(
        'li',
        'flex items-baseline gap-inline',
        el(
          'span',
          'shrink-0 badge badge-primary badge-soft badge-sm font-mono tabular-nums',
          text(String(i + 1)),
        ),
        el('span', 'text-sm', text(step)),
      ),
    )
  })
  return el(
    'div',
    'max-w-3xl mb-section',
    el('h1', 'font-display text-display', text(t('firstCall.title'))),
    el('p', 'text-subtle mt-2', text(t('firstCall.intro'))),
    list,
    el(
      'p',
      'text-sm text-faint mt-block',
      text(t('firstCall.picked', { method: op.method.toUpperCase(), path: op.path })),
    ),
  )
}

export const MAIN_ID = 'apidoc-main'

export function skipToContentLink() {
  const link = el(
    'a',
    'sr-only focus:not-sr-only focus:fixed focus:start-2 focus:top-2 focus:z-50 focus:size-auto btn btn-primary btn-sm',
    text(t('a11y.skipToContent')),
  )
  link.href = `#${MAIN_ID}`
  link.dataset.skipLink = ''
  link.addEventListener('click', (event) => {
    event.preventDefault()
    document.getElementById(MAIN_ID)?.focus()
  })
  return link
}
