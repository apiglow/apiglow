// Must stay the first import: it starts the schema fetch before the libraries evaluate.
import { prefetchedSchema } from './boot-prefetch.js'
import './styles/app.css'
import './components/api-nav.js'
import './components/api-endpoint-doc.js'
import './components/env-switcher.js'
import './components/env-manager.js'
import './components/env-setup-dialog.js'
import './components/env-setup-builder.js'
import './components/env-share-dialog.js'
import './components/api-try-it-panel.js'
import './components/api-webhook-simulator.js'
import './components/request-history-list.js'
import './components/md-page.js'
import './components/api-scenario-view.js'
import './components/audit-report.js'
import './components/scenario-stepper.js'
import './components/scenario-edit-bar.js'
import './components/schema-changelog.js'
import './components/search-palette.js'
import './components/about-dialog.js'
import './components/import-dialog.js'
import './components/settings-panel.js'
import './components/spec-switcher.js'
import './components/theme-switcher.js'
import { followSystemTheme, resolveInitialTheme } from './components/theme-switcher.js'
import './components/lang-switcher.js'
import { resolveInitialLanguage } from './components/lang-switcher.js'
import { hostConfig } from './config.js'
import { EnvStore } from './env/store.js'
import { HostCredentials, voidCredentials } from './env/host-credentials.js'
import { VariableSource } from './env/variables.js'
import { StorageLimitError } from './storage/errors.js'
import { HistoryStore } from './storage/history.js'
import { recentCalls, topOperations } from './storage/metrics.js'
import { ScenarioStore } from './storage/scenarios.js'
import { createScenario, createStep, decodeScenarioFile } from './scenarios/model.js'
import { decodeScenarioLink } from './export/scenario-share.js'
import { readPref, setSpecScope, writePref } from './storage/prefs.js'
import { currentLanguage, extendEnglish, setLanguage, t } from './i18n/index.js'
import { decodeShareState } from './export/share.js'
import { oauthErrorMessage } from './components/oauth-block.js'
import { attachVariableAutocomplete } from './components/variable-autocomplete.js'
import {
  applicableSchemes,
  buildAuthInjection,
  credentialsStatus,
  suggestedVariables,
} from './openapi/auth.js'
import { pickFirstCallOperation } from './openapi/first-call.js'
import { applyResult, historyEntry, send } from './openapi/send.js'
import { loadConfigScenarios } from './scenarios/loader.js'
import { runScenario } from './scenarios/runner.js'
import { createStepController } from './scenarios/step-controller.js'
import { fetchTextCached } from './components/remote-text.js'
import { oauthSuggestedVariables } from './openapi/oauth.js'
import { pendingOAuthSpecId, resumeAuthorizationLogin } from './openapi/oauth-flow.js'
import {
  loadApiModel,
  loadInlineApiModel,
  parseDocumentText,
  SchemaLoadError,
} from './openapi/loader.js'
import { isArazzoDocument, parseArazzo } from './import/arazzo.js'
import { serverTemplate, serverUrl } from './openapi/servers.js'
import {
  emptyRoute,
  homeHash,
  opHash,
  parseHash,
  parseSetupLink,
  scenarioHash,
  setRouteSpecId,
  startRouter,
} from './router.js'
import {
  normalizeSpecsConfig,
  resolveActiveSpecId,
  resolveSpecConfig,
  SpecConfigError,
} from './specs.js'
import { normalizeAnnouncements, rememberDismissed, visibleAnnouncements } from './announcements.js'
import { announcementBar } from './components/announcement-bar.js'
import { aiMenu } from './components/ai-menu.js'
import { loadAnnouncementSources } from './shell/announcements.js'
import { buildOperationIndex, setOperationIndex } from './docs/operations.js'
import {
  flattenDocsOutline,
  mergeDocsPages,
  resolveDocsOutline,
  setDocsPageIndex,
} from './docs/pages.js'
import { loadDocsPageSource } from './components/docs-source.js'
import { el } from './components/dom.js'
import { envForWrite } from './components/env-write.js'
import { loadDocsSources } from './shell/docs.js'
import { applyHead, applyNoIndex, headFor } from './shell/head.js'
import { createPanels } from './shell/panels.js'
import { createToolbar } from './shell/toolbar.js'
import { injectCustomThemes } from './shell/themes.js'
import { createSetupLinks } from './shell/setup-links.js'
import { createSpecExports } from './shell/spec-exports.js'
import { createSearchPalette } from './shell/search.js'
import { createToaster } from './shell/toasts.js'
import { header, headerSearchButton, headerSearchField, markSpecHome } from './shell/header.js'
import {
  MAIN_ID,
  errorView,
  firstCallIntro,
  loadingView,
  notFoundView,
  skipToContentLink,
  specDownloadNotes,
  welcomeView,
} from './shell/views.js'

// Vite's lib build extracts app.css without injecting it.
let cssLink = null
if (import.meta.env.PROD) {
  cssLink = document.createElement('link')
  cssLink.rel = 'stylesheet'
  cssLink.href = new URL(/* @vite-ignore */ './app.css', import.meta.url).href
  document.head.append(cssLink)
}

// Call only once app.css has loaded: `fonts.load` matches registered faces only.
function preloadDisplayFont() {
  document.fonts?.load('1em "Source Serif 4 Variable"').catch(() => {})
}
if (cssLink) cssLink.addEventListener('load', preloadDisplayFont)
else preloadDisplayFont()

function readHostConfig() {
  let raw = null
  const configEl = document.getElementById('api-doc-config')
  if (configEl) {
    try {
      raw = JSON.parse(configEl.textContent)
    } catch (err) {
      console.error('[api-doc] Invalid JSON in #api-doc-config:', err)
    }
  }
  if (!raw && typeof window.API_DOC_CONFIG === 'object') raw = window.API_DOC_CONFIG
  return hostConfig(raw)
}

function whenIdle(fn) {
  if (typeof requestIdleCallback === 'function') requestIdleCallback(() => fn(), { timeout: 2000 })
  else setTimeout(fn, 150)
}

function loadErrorMessage(err) {
  if (!(err instanceof SchemaLoadError)) return t('error.load.unexpected')
  switch (err.code) {
    case 'network':
      return t('error.load.network')
    case 'http':
      return t('error.load.http', { status: err.detail.status })
    case 'malformed':
      return err.detail.problems?.length ? t('error.load.malformedAt') : t('error.load.malformed')
    case 'unsupported-version':
      return t('error.load.unsupportedVersion', { found: err.detail.found ?? '?' })
    default:
      return t('error.load.invalidSchema')
  }
}

const LISTED_PROBLEMS = 10

function loadErrorProblems(err) {
  const problems = err instanceof SchemaLoadError ? (err.detail?.problems ?? []) : []
  const lines = problems
    .slice(0, LISTED_PROBLEMS)
    .map((problem) => t('error.load.problem', problem))
  if (problems.length > LISTED_PROBLEMS) {
    lines.push(t('error.load.moreProblems', { count: problems.length - LISTED_PROBLEMS }))
  }
  return lines
}

const ANNOUNCEMENTS_DISMISSED = 'announcements.dismissed'

function appLayout(
  loaded,
  config,
  specsConfig,
  activeSpec,
  { docsError = null, setupPayload = null } = {},
) {
  const { model } = loaded
  const nav = document.createElement('api-nav')
  const main = el('main', 'flex-1 min-w-0 lg:overflow-y-auto p-4 sm:p-6 lg:p-8 pb-24 lg:pb-8')
  main.id = MAIN_ID
  main.tabIndex = -1
  const doc = document.createElement('api-endpoint-doc')
  const mdPage = document.createElement('md-page')
  const scenarioView = document.createElement('api-scenario-view')
  const mountScenarioView = () => {
    if (main.firstChild !== scenarioView || main.childNodes.length > 1)
      main.replaceChildren(scenarioView)
  }
  const byId = new Map([...model.operations, ...model.webhooks].map((op) => [op.id, op]))
  const scenarioOps = [...byId.values()]
  const navOrder = []
  {
    const seen = new Set()
    for (const group of model.groups) {
      for (const id of group.operationIds) {
        if (!seen.has(id) && byId.has(id)) {
          seen.add(id)
          navOrder.push(id)
        }
      }
    }
    for (const webhook of model.webhooks) {
      if (!seen.has(webhook.id)) {
        seen.add(webhook.id)
        navOrder.push(webhook.id)
      }
    }
  }
  const docsOutline = resolveDocsOutline(config.docsPages, currentLanguage())
  const pages = flattenDocsOutline(docsOutline)
  mdPage.feedback =
    typeof config.feedback?.url === 'string' && config.feedback.url.trim()
      ? { url: config.feedback.url }
      : null
  const pageBySlug = new Map(pages.map((p) => [p.slug, p]))
  const homePage = pages.find((page) => page.home) ?? null
  setOperationIndex(buildOperationIndex(model))
  setDocsPageIndex(pages)
  const tryItConfig = config.tryIt
  const branding = config.branding

  const envStore = new EnvStore(config.environments, { locked: config.environmentsLocked === true })
  hostCredentials.context = { specId: activeSpec.id, schemes: model.securitySchemes }
  const variables = new VariableSource({ envStore, host: hostCredentials })
  const variablesFor = (env = envStore.selected()) => variables.for(env)
  mdPage.variables = variables
  const fillFromHost = () => {
    if (!hostCredentials.hasProvider) return
    whenIdle(() => {
      if (!voidCredentials(model.securitySchemes, envStore.variablesOf()).length) return
      hostCredentials.request('initial')
    })
  }
  hostCredentials.addEventListener('provider', fillFromHost)
  fillFromHost()
  const historyStore = new HistoryStore(config.history, {
    specId: activeSpec.id,
    scoped: specsConfig.multi,
  })
  const scenariosEnabled = config.features.scenarios !== false
  const ciEnabled = config.features.ci !== false
  const auditEnabled = config.features.audit !== false
  // A getter: reading `loaded.source` here would rebuild the raw document at boot.
  const auditInput = auditEnabled
    ? {
        get source() {
          return loaded.source
        },
        document: loaded.document,
        model,
        problems: loaded.problems,
        rawConfig: config.audit,
      }
    : null
  const firstCallOp = config.features.onboarding === true ? pickFirstCallOperation(model) : null
  const configScenarios = scenariosEnabled ? config.scenarios : []
  let configRecords = configScenarios.map((entry) => ({
    id: entry.id,
    title: entry.title,
    pinned: entry.pinned,
    entryId: entry.id,
    url: entry.url,
    scenario: null,
    warnings: [],
    error: null,
  }))
  const scenarioStore = new ScenarioStore({ specId: activeSpec.id, scoped: specsConfig.multi })
  let localScenarios = []
  const envSwitcher = document.createElement('env-switcher')
  envSwitcher.store = envStore
  envSwitcher.variables = variables
  const authVariables = model.securitySchemes.flatMap((s) => suggestedVariables(s))
  envSwitcher.authVariables = authVariables
  const pageUrl = `${window.location.origin}${window.location.pathname}`
  const schemaUrl = activeSpec.url ? new URL(activeSpec.url, window.location.href).href : pageUrl
  const snapshotKey = activeSpec.url ? schemaUrl : `${pageUrl}#spec=${activeSpec.id}`
  let envManager = null
  if (!envStore.locked) {
    envManager = document.createElement('env-manager')
    envManager.store = envStore
    envManager.servers = model.servers.map((server) => ({
      ...server,
      url: serverTemplate(server),
    }))
    envManager.suggestedVariables = model.securitySchemes.flatMap((s) => [
      ...suggestedVariables(s),
      ...oauthSuggestedVariables(s),
    ])
    envSwitcher.onManage = () => envManager.open()
    mdPage.onManageEnv = () => envManager.open()
  }

  const { node: toasts, show: showToast } = createToaster()

  const { previewSetupLink, openSetupBuilder, openShareDialog } = createSetupLinks({
    envStore,
    specId: activeSpec.id,
    multiSpec: specsConfig.multi,
    mount: (node) => layout.appendChild(node),
    notify: showToast,
  })

  if (envManager) {
    envManager.onShare = openShareDialog
    envManager.onBuild = openSetupBuilder
  }

  const fallbackBaseUrl = model.servers[0] ? serverUrl(model.servers[0]) : ''

  const tryIt = document.createElement('api-try-it-panel')
  tryIt.context = {
    model,
    envStore,
    variables,
    history: historyStore,
    proxyUrl: tryItConfig.proxyUrl,
    requestCredentials: tryItConfig.requestCredentials,
    fallbackBaseUrl,
    onManageEnv: envManager ? () => envManager.open() : null,
    oauthClientIds: Object.fromEntries(
      Object.entries(config.oauth ?? {}).map(([name, entry]) => [name, entry?.clientId ?? null]),
    ),
    notify: showToast,
    onOpenHistory: (opId) => historyList.open({ opId }),
  }

  const webhookSim = document.createElement('api-webhook-simulator')
  webhookSim.context = {
    proxyUrl: tryItConfig.proxyUrl,
    requestCredentials: tryItConfig.requestCredentials,
    envStore,
  }

  resumeAuthorizationLogin().then((result) => {
    if (!result) return
    if (result.returnHash && result.returnHash !== window.location.hash) {
      window.location.hash = result.returnHash
    }
    if (result.error) {
      showToast('error', oauthErrorMessage(result.error))
      return
    }
    const env = envStore.get(result.envId) ?? envForWrite(envStore)
    if (!env) {
      showToast('error', t('env.lockedNone'))
      return
    }
    envStore.setVariable(env.id, `auth.${result.schemeName}`, result.token, { sensitive: true })
    showToast('success', t('oauth.tokenSaved', { env: env.name }))
  })

  const { llmsFullExport, llmsTextExport, mcpContext, specDownload, exportBaseUrl } =
    createSpecExports({
      model,
      pages,
      outline: docsOutline,
      scenarios: configScenarios,
      ops: scenarioOps,
      fetchText: fetchTextCached,
      envStore,
      fallbackBaseUrl,
      activeSpec,
      schemaUrl,
      pageUrl,
      overlays: loaded.overlays,
      specOverlays: config.openapi.overlays ?? [],
    })
  doc.credentialsResolver = (scheme) => {
    const env = envStore.selected()
    if (!env) return null
    const rows = credentialsStatus(scheme, variablesFor(env))
    return rows.length && rows.every((row) => row.set) ? { envName: env.name } : null
  }

  const syncDocBaseUrl = () => {
    doc.exportBaseUrl = exportBaseUrl()
    doc.baseUrl = envStore.selected()?.baseUrl || fallbackBaseUrl
  }
  syncDocBaseUrl()
  envStore.addEventListener('change', syncDocBaseUrl)
  envStore.addEventListener('change', () => showEditBar())
  const stepper = document.createElement('scenario-stepper')
  const editBar = document.createElement('scenario-edit-bar')
  const {
    navAside,
    navResizer,
    tryItAside,
    tryItResizer,
    scrim,
    navToggle,
    tryItFab,
    setOpenPanel,
    closePanels,
    syncPanels,
  } = createPanels({
    nav,
    tryIt,
    webhookSim,
    banners: [editBar, stepper],
    scenarioActive: () => stepController.active,
    scenarioOwned: () => stepController.active || editingContext() !== null,
  })

  // Flush before any doc→panel message: an edit sent to a panel without its operation is lost.
  let pendingPanelLoad = null
  const flushPanelLoad = () => {
    const load = pendingPanelLoad
    pendingPanelLoad = null
    load?.()
  }

  doc.addEventListener('tryit-edit', (event) => {
    flushPanelLoad()
    tryIt.applyDocEdit(event.detail)
  })
  tryIt.addEventListener('tryit-state', (event) => doc.syncTryItValues(event.detail))
  doc.addEventListener('tryit-response-status', (event) => {
    flushPanelLoad()
    tryIt.showResponseExample(event.detail.status)
  })
  tryIt.addEventListener('tryit-response-status', (event) =>
    doc.showResponseStatus(event.detail.status),
  )

  const {
    node: searchPalette,
    rebuild: rebuildSearchIndex,
    open: openSearchPalette,
  } = createSearchPalette({
    model,
    pages,
    scenarios: () => [
      ...configRecords.map((record) => ({
        id: record.id,
        title: record.title,
        description: record.scenario?.description,
        stepTitles: (record.scenario?.steps ?? []).map(
          (step) => byId.get(step.opId)?.summary || step.opId,
        ),
      })),
      ...localScenarios.map((scenario) => ({
        id: scenario.id,
        title: scenario.name,
        description: scenario.description,
        stepTitles: scenario.steps.map((step) => byId.get(step.opId)?.summary || step.opId),
      })),
    ],
  })

  let historyEntries = []
  const metricsOf = (opId) => recentCalls(historyEntries, opId, { specId: historyStore.specId })
  const applyLocalMetrics = () => {
    doc.recentCalls = metricsOf(currentOpId)
    const route = parseHash(window.location.hash)
    if (route.type === 'overview' || (route.type === null && !homePage)) showWelcome()
  }
  const refreshLocalMetrics = async () => {
    try {
      historyEntries = await historyStore.list()
    } catch (err) {
      console.error('[api-doc] history read failed:', err)
      return
    }
    applyLocalMetrics()
  }
  historyStore.addEventListener('change', refreshLocalMetrics)
  whenIdle(refreshLocalMetrics)
  doc.onOpenHistory = (opId) => historyList.open({ opId })

  const showNotFound = (message) =>
    main.replaceChildren(notFoundView(message, () => openSearchPalette()))

  let currentOpId = null
  const {
    changelog,
    changelogBtn,
    changesFor,
    historyList,
    historyBtn,
    menu,
    settingsPanel,
    userOverlayBtn,
    importDialog,
    importBtn,
    aboutDialog,
  } = createToolbar({
    model,
    nav,
    doc,
    byId,
    snapshotKey,
    currentOpId: () => currentOpId,
    whenIdle,
    historyStore,
    scenarioStore,
    envStore,
    requestCredentials: tryItConfig.requestCredentials,
    themes: config.theme.available,
    themeDefault: config.theme.default,
    languages: config.language.available,
    languageDefault: config.language.default,
    diagnostics: {
      appVersion: __APP_VERSION__,
      apiVersion: model.info.version,
      openapiVersion: model.sourceVersion,
      convertedFrom: model.convertedFrom,
      schemaUrl,
      specId: specsConfig.multi ? activeSpec.id : null,
      overlays: loaded.overlays,
    },
    auditEnabled,
    schemaSource: () => loaded.source,
    overlayWarnings: loaded.overlays?.warnings ?? [],
    importBaseUrls: [...envStore.list().map((env) => env.baseUrl), fallbackBaseUrl].filter(Boolean),
    build: {
      name: __APP_NAME__,
      version: __APP_VERSION__,
      homepage: __APP_HOMEPAGE__,
      bugs: __APP_BUGS__,
    },
  })
  let pendingHistoryEntry = null
  historyList.onLoadEntry = (entry) => {
    if (parseHash(window.location.hash).id === entry.opId) {
      tryIt.loadEntry(entry)
    } else {
      pendingHistoryEntry = entry
      window.location.hash = opHash(entry.opId)
    }
  }

  let specSwitcher = null
  if (specsConfig.multi && specsConfig.specs.length > 1) {
    specSwitcher = document.createElement('spec-switcher')
    specSwitcher.specs = {
      specs: specsConfig.specs,
      activeId: activeSpec.id,
    }
    specSwitcher.onSelect = (specId) => {
      if (specId === activeSpec.id) return
      writePref('spec.selected', specId)
      window.history.replaceState(null, '', `#/s/${specId}/`)
      window.location.reload()
    }
  }

  const columns = el(
    'div',
    'flex flex-1 min-h-0 flex-col lg:flex-row overflow-y-auto lg:overflow-visible',
    navAside,
    navResizer,
    main,
    tryItResizer,
    tryItAside,
  )

  const announcementWarnings = []
  const announcements = normalizeAnnouncements(config.announcements, announcementWarnings)
  for (const warning of announcementWarnings) console.warn('[api-doc]', warning)

  const specTitle = specSwitcher ? activeSpec.title : null
  const bar = header({
    branding,
    apiVersion: model.info.version,
    navToggle,
    specSwitcher,
    specTitle,
    status: [changelogBtn, userOverlayBtn],
    searchField: headerSearchField(() => openSearchPalette(), { compact: specTitle !== null }),
    searchButton: headerSearchButton(() => openSearchPalette()),
    tools: [
      aiMenu({ llmsTextExport, llmsFullExport, mcp: mcpContext }),
      envSwitcher,
      historyBtn,
      importBtn,
    ],
    appMenu: menu,
  })

  const layout = el(
    'div',
    'h-screen flex flex-col bg-base-100 text-base-content',
    skipToContentLink(),
    announcementBar(
      visibleAnnouncements(announcements, { dismissed: readPref(ANNOUNCEMENTS_DISMISSED, []) }),
      {
        onDismiss: (key) =>
          writePref(
            ANNOUNCEMENTS_DISMISSED,
            rememberDismissed(readPref(ANNOUNCEMENTS_DISMISSED, []), key),
          ),
      },
    ),
    bar,
    columns,
    scrim,
    tryItFab,
    envManager,
    historyList,
    searchPalette,
    changelog,
    settingsPanel,
    importDialog,
    aboutDialog,
    toasts,
  )
  nav.model = model

  nav.docs = docsOutline
  nav.docsError = docsError
  nav.homeSlug = homePage?.slug ?? null
  nav.scenariosEnabled = scenariosEnabled
  nav.firstCall = Boolean(firstCallOp)

  const writeScenario = async (what, run) => {
    try {
      return await run()
    } catch (err) {
      console.error(`[api-doc] scenario ${what} failed:`, err)
      const limit = err instanceof StorageLimitError
      showToast(
        'error',
        limit ? t('scenario.limitReached', { limit: err.limit }) : t('scenario.saveError'),
      )
      return null
    }
  }

  const captureTargets = {
    list: () => localScenarios.map((scenario) => ({ id: scenario.id, name: scenario.name })),
    add: (scenarioId, { opId, request }) =>
      writeScenario('capture', async () => {
        const step = createStep({ opId, request })
        const target = scenarioId ? localScenarios.find((s) => s.id === scenarioId) : null
        let id = scenarioId
        if (target) {
          await scenarioStore.update({ ...target, steps: [...target.steps, step] })
        } else {
          id = await scenarioStore.add({
            ...createScenario({ name: t('scenario.newName') }),
            steps: [step],
          })
        }
        showToast(
          'success',
          t('scenario.stepAdded', { name: target?.name ?? t('scenario.newName') }),
        )
        historyList.close()
        scenarioView.focusStep = step.id
        window.location.hash = scenarioHash(id)
      }),
  }
  tryIt.capture = scenariosEnabled ? captureTargets : null
  historyList.capture = scenariosEnabled ? captureTargets : null
  historyList.scenarioName = scenariosEnabled
    ? (id) =>
        configRecords.find((record) => record.id === id)?.title ??
        localScenarios.find((s) => s.id === id)?.name ??
        null
    : null

  const authInjectionFor = (op, variables) => {
    const scheme = applicableSchemes(model, op).schemes[0]
    return scheme ? buildAuthInjection(scheme, variables) : null
  }

  let pendingStep = null
  let pendingDraft = null
  scenarioView.context = {
    model,
    schemaUrl,
    ci: ciEnabled,
    actions: {
      update: (scenario) => writeScenario('update', () => scenarioStore.update(scenario)),
      remove: async (scenario) => {
        const done = await writeScenario('delete', () =>
          scenarioStore.remove(scenario.id).then(() => true),
        )
        if (done) window.location.hash = homeHash()
      },
      duplicate: async (scenario) => {
        const copy = await writeScenario('duplicate', () =>
          scenarioStore.duplicate(scenario, {
            name: t('scenario.copyOf', { name: scenario.name }),
          }),
        )
        if (copy) window.location.hash = scenarioHash(copy.id)
      },
      openStep: (step, scenario) => startStepEditing(scenario, step),
      recaptureStep: (step) => (tryIt.operationId === step.opId ? tryIt.captureRequest() : null),
      run: async (scenario, { proxy = false, onStep } = {}) => {
        const env = envStore.selected()
        const variables = variablesFor(env)
        const runId = crypto.randomUUID()
        const sender = async (built, { step, index, op }) => {
          const entry = historyEntry({ op, env, built, proxied: !!(proxy && tryItConfig.proxyUrl) })
          entry.scenario = { id: scenario.id, runId, stepId: step.id, stepIndex: index }
          const result = await send(built, {
            proxyUrl: tryItConfig.proxyUrl,
            proxyEnabled: proxy,
            credentials: tryItConfig.requestCredentials,
            ...(step.timeout ? { signal: AbortSignal.timeout(step.timeout) } : {}),
          })
          applyResult(entry, result)
          historyStore
            .add(entry)
            .catch((err) => console.error('[api-doc] history write failed:', err))
          return result
        }
        for await (const result of runScenario(scenario, {
          ops: scenarioOps,
          baseUrl: env?.baseUrl || fallbackBaseUrl,
          variables,
          authInjectionFor,
          sender,
        })) {
          onStep?.(result)
        }
      },
      runStepByStep: (scenario) => {
        endStepEditing()
        stepController.start(scenario)
      },
      persist: async (extracts) => {
        const env = envForWrite(envStore)
        if (!env) {
          showToast('error', t('env.lockedNone'))
          return
        }
        for (const extract of extracts) {
          envStore.setVariable(env.id, extract.name, extract.value, {
            sensitive: extract.sensitive,
          })
        }
        showToast('success', t('scenario.persisted', { count: extracts.length, env: env.name }))
      },
      stepResponses: async (scenario) => {
        const responses = new Map()
        const wanted = new Set(scenario.steps.map((step) => step.opId))
        const byOp = new Map()
        for (const entry of await historyStore.list()) {
          if (!entry.response) continue
          const stepId = entry.scenario?.stepId
          if (stepId && !responses.has(stepId)) responses.set(stepId, entry.response)
          if (wanted.has(entry.opId) && !byOp.has(entry.opId)) byOp.set(entry.opId, entry.response)
        }
        for (const step of scenario.steps) {
          if (!responses.has(step.id) && byOp.has(step.opId))
            responses.set(step.id, byOp.get(step.opId))
        }
        return responses
      },
      env: () => {
        const env = envStore.selected()
        return {
          id: env?.id ?? null,
          name: env?.name ?? null,
          variables: variablesFor(env),
        }
      },
      manageEnv: envManager ? () => envManager.open() : null,
      openHistory: (options) => historyList.open(options),
      proxyAvailable: !!tryItConfig.proxyUrl,
      notify: showToast,
      importFile: () => filePicker.click(),
      acceptImport: (scenario) => importScenario(scenario),
      cancelImport: () => {
        window.location.hash = homeHash()
      },
    },
  }

  const importScenario = async (scenario) => {
    const id = await writeScenario('import', () => scenarioStore.add(scenario))
    if (!id) return
    showToast('success', t('scenario.import.done', { name: scenario.name }))
    window.location.hash = scenarioHash(id)
  }

  const filePicker = el('input', 'hidden')
  filePicker.type = 'file'
  filePicker.accept = 'application/json,.json,.yaml,.yml'
  filePicker.addEventListener('change', async () => {
    const file = filePicker.files?.[0]
    // Without the reset, picking the same file again fires no `change` event.
    filePicker.value = ''
    if (!file) return
    const text = await file.text()
    let document = null
    try {
      document = await parseDocumentText(text)
    } catch {
      document = null
    }
    if (isArazzoDocument(document)) {
      importArazzoDocument(document)
      return
    }
    const { scenario, errors } = decodeScenarioFile(document ?? text)
    if (!scenario) {
      console.error('[api-doc] scenario file rejected:', errors)
      showToast('error', t('scenario.import.invalid'))
      return
    }
    importScenario(scenario)
  })

  const importArazzoDocument = async (document) => {
    const { scenarios, warnings, errors } = parseArazzo(document, { ops: scenarioOps })
    if (!scenarios.length) {
      console.error('[api-doc] Arazzo import rejected:', errors, warnings)
      showToast('error', t('scenario.import.invalid'))
      return
    }
    if (warnings.length) console.warn('[api-doc] Arazzo import:', warnings)
    let firstId = null
    for (const scenario of scenarios) {
      const id = await writeScenario('import', () => scenarioStore.add(scenario))
      if (!id) return
      firstId ??= id
    }
    showToast('success', t('scenario.import.arazzoDone', { count: scenarios.length }))
    if (warnings.length) {
      showToast('warning', t('scenario.import.arazzoIssues', { count: warnings.length }))
    }
    window.location.hash = scenarioHash(firstId)
  }
  layout.append(filePicker)

  const showImport = (data) => {
    const { scenario, errors } = decodeScenarioLink(data)
    if (!scenario) {
      console.error('[api-doc] shared scenario rejected:', errors)
      showNotFound(t('scenario.import.invalid'))
      return
    }
    scenarioView.source = { kind: 'import', scenario }
    mountScenarioView()
  }
  const stepController = createStepController({
    context: () => {
      const env = envStore.selected()
      return {
        ops: scenarioOps,
        baseUrl: env?.baseUrl || fallbackBaseUrl,
        variables: variablesFor(env),
        authInjectionFor,
      }
    },
    panel: {
      snapshot: () => tryIt.snapshotDraft(),
      setVariables: (variables) => {
        tryIt.runVariables = variables
      },
      load: ({ step, variables }) => openStepInPanel(step, { variables }),
    },
    stepper: {
      show: (state) => {
        stepper.state = state
        syncPanels()
        revealStepper()
      },
    },
    report: {
      push: (result) => scenarioView.pushStepResult(result),
      end: () => scenarioView.endRun(),
    },
    onFinish: ({ scenario, draft, wrapUp }) => {
      pendingDraft = draft
      syncPanels()
      if (wrapUp) window.location.hash = scenarioHash(scenario.id)
    },
    onError: (err) => {
      console.error('[api-doc] scenario step run failed:', err)
      showToast('error', t('scenario.runError'))
    },
  })
  stepper.onDecision = (kind, payload) => {
    if (kind === 'provide' && payload?.persist) {
      const env = envForWrite(envStore)
      if (env) {
        for (const [name, entry] of Object.entries(payload.variables)) {
          envStore.setVariable(env.id, name, entry.value, { sensitive: false })
        }
      } else {
        showToast('error', t('env.lockedNone'))
      }
    }
    stepController.decide(kind, payload)
  }
  tryIt.entryDecorator = (_entry, op) => stepController.decorateEntry(op.id)
  tryIt.addEventListener('tryit-response', (event) =>
    stepController.onResponse(event.detail.entry.opId, event.detail.result),
  )

  let editingStep = null

  const editingContext = () => {
    if (!editingStep) return null
    const scenario = localScenarios.find((s) => s.id === editingStep.scenarioId)
    const index = scenario?.steps.findIndex((s) => s.id === editingStep.stepId) ?? -1
    return index >= 0 ? { scenario, index, step: scenario.steps[index] } : null
  }

  const startStepEditing = (scenario, step) => {
    if (scenario?.source !== 'local') {
      openStepInPanel(step)
      return
    }
    editingStep = { scenarioId: scenario.id, stepId: step.id, opId: step.opId }
    showEditBar()
    openStepInPanel(step)
  }

  const templateVariables = () => {
    const variables = []
    const seen = new Set()
    const add = (name, from) => {
      if (seen.has(name)) return
      seen.add(name)
      variables.push({ name, from })
    }
    const context = editingContext()
    if (context) {
      context.scenario.steps.slice(0, context.index).forEach((previous, i) => {
        for (const extract of previous.extract ?? []) add(extract.name, i + 1)
      })
    }
    for (const name of Object.keys(tryIt.runVariables ?? {})) add(name, 'run')
    for (const name of Object.keys(variablesFor())) add(name, null)
    return variables
  }

  attachVariableAutocomplete(tryIt, templateVariables)
  attachVariableAutocomplete(doc, templateVariables)

  const showEditBar = () => {
    const context = editingContext()
    if (!context) {
      editBar.state = null
      syncPanels()
      return
    }
    editBar.state = {
      index: context.index,
      total: context.scenario.steps.length,
      scenarioName: context.scenario.name,
      variables: templateVariables(),
    }
    syncPanels()
  }

  const endStepEditing = () => {
    editingStep = null
    editBar.state = null
    syncPanels()
  }

  const editedRequest = (step) => (tryIt.operationId === step.opId ? tryIt.captureRequest() : null)

  editBar.onSave = () => {
    const context = editingContext()
    if (!context) {
      endStepEditing()
      return
    }
    const request = editedRequest(context.step)
    if (!request) {
      showToast('error', t('scenario.recaptureNeedsPanel'))
      return
    }
    const next = { ...context.scenario, steps: [...context.scenario.steps] }
    next.steps[context.index] = { ...context.step, request }
    writeScenario('update', () => scenarioStore.update(next))
    showToast('success', t('scenario.stepUpdated'))
  }

  editBar.onClose = () => {
    const context = editingContext()
    const request = context ? editedRequest(context.step) : null
    const dirty = request && JSON.stringify(request) !== JSON.stringify(context.step.request)
    if (dirty && !window.confirm(t('scenario.edit.discardConfirm'))) return
    const scenarioId = editingStep?.scenarioId
    endStepEditing()
    if (scenarioId) window.location.hash = scenarioHash(scenarioId)
  }

  const openStepInPanel = (step, { variables } = {}) => {
    const op = byId.get(step.opId)
    if (!op) return
    if (parseHash(window.location.hash).id === op.id) {
      tryIt.loadRequest({ op, request: step.request, variables })
      return
    }
    if (variables !== undefined) tryIt.runVariables = variables
    pendingStep = step
    window.location.hash = opHash(op.id)
  }

  importDialog.onOpen = ({ opId, request, variables }) => {
    openStepInPanel({ opId, request }, { variables: variables ?? {} })
  }

  const revealStepper = () => {
    const active = stepController.active || editingStep !== null
    if (active && !window.matchMedia('(min-width: 1024px)').matches) setOpenPanel('tryit')
  }

  const refreshScenarioLists = () => {
    nav.scenarios = [
      ...configRecords.map((record) => ({
        id: record.id,
        title: record.title,
        source: 'config',
      })),
      ...localScenarios.map((scenario) => ({
        id: scenario.id,
        title: scenario.name,
        source: 'local',
      })),
    ]
    rebuildSearchIndex()
  }

  let scenariosReady = Promise.resolve()
  const syncScenarios = () => {
    if (!scenariosEnabled) return scenariosReady
    scenariosReady = scenarioStore
      .list()
      .then((scenarios) => {
        localScenarios = scenarios
      })
      .catch((err) => console.error('[api-doc] scenario store read failed:', err))
      .then(refreshScenarioLists)
    return scenariosReady
  }
  syncScenarios()

  const configScenariosReady = configScenarios.length
    ? loadConfigScenarios(configScenarios, { ops: scenarioOps, fetchText: fetchTextCached }).then(
        (records) => {
          configRecords = records
          for (const record of records) {
            if (record.error)
              console.error('[api-doc] scenario load failed:', record.entryId, record.error)
            else if (record.warnings.length)
              console.warn('[api-doc] scenario issues:', record.id, record.warnings)
          }
          refreshScenarioLists()
          return records
        },
      )
    : Promise.resolve(configRecords)
  scenarioStore.addEventListener('change', () => syncScenarios().then(() => refreshScenarioRoute()))
  nav.onNewScenario = async () => {
    const scenario = createScenario({ name: t('scenario.newName') })
    const id = await writeScenario('creation', () => scenarioStore.add(scenario))
    if (id) window.location.hash = scenarioHash(id)
  }

  let currentScenarioId = null
  const showScenario = async (id) => {
    currentScenarioId = id
    await configScenariosReady
    if (currentScenarioId !== id) return
    const record = configRecords.find((candidate) => candidate.id === id)
    if (record?.scenario) {
      scenarioView.source = {
        kind: 'config',
        scenario: record.scenario,
        warnings: record.warnings,
        arazzo: record.arazzo,
        url: record.url,
      }
      mountScenarioView()
      applyHead(
        headFor({ type: 'scenario', scenario: record.scenario, title: record.title }, model),
      )
      return
    }
    if (record) {
      showNotFound(t('scenario.loadError', { url: record.url || record.entryId }))
      return
    }
    await scenariosReady
    if (currentScenarioId !== id) return
    const local = localScenarios.find((s) => s.id === id)
    if (!local) {
      showNotFound(t('scenario.notFound'))
      return
    }
    scenarioView.source = { kind: 'local', scenario: local }
    mountScenarioView()
    applyHead(headFor({ type: 'scenario', scenario: local }, model))
  }
  const refreshScenarioRoute = () => {
    if (currentScenarioId) showScenario(currentScenarioId)
  }

  const auditView = document.createElement('audit-report')
  auditView.download = {
    ...specDownload,
    notes: specDownloadNotes(model, loaded.overlays, { audit: true }),
    onError: () => showToast('error', t('welcome.specError')),
  }
  let auditReport = null
  let auditPending = null
  let auditVisible = false
  const computeAudit = async () => {
    const audit = await loadAudit()
    const { config: rules, errors } = audit.readAuditConfig(auditInput.rawConfig)
    for (const error of errors) console.warn('[api-doc]', error)
    const run = audit.auditRun({ ...auditInput, config: rules })
    const steps = audit.RULES.length + 2
    let done = 0
    let step = run.next()
    while (!step.done) {
      await new Promise((resolve) => {
        if (!document.hidden) return requestAnimationFrame(() => resolve())
        const channel = new MessageChannel()
        channel.port1.onmessage = () => resolve()
        channel.port2.postMessage(null)
      })
      done += 1
      if (auditVisible) auditView.progress = Math.min(1, done / steps)
      step = run.next()
    }
    return step.value
  }
  const showAudit = async () => {
    if (!auditReport) {
      if (!auditPending) auditView.progress = 0
      if (main.firstChild !== auditView) main.replaceChildren(auditView)
      auditPending ??= computeAudit()
      try {
        auditReport = await auditPending
      } catch (err) {
        console.error('[api-doc] the schema audit could not be loaded:', err)
        auditPending = null
        if (auditVisible) {
          showToast('error', t('audit.loadFailed'))
          main.replaceChildren(errorView(t('audit.loadFailed')))
        }
        return
      }
      if (!auditVisible) return
    }
    auditView.report = auditReport
    main.replaceChildren(auditView)
  }

  const showDocsPage = (page, anchor) => {
    const index = pages.indexOf(page)
    mdPage.pager =
      index < 0 ? null : { prev: pages[index - 1] ?? null, next: pages[index + 1] ?? null }
    mdPage.page = page
    mdPage.anchor = anchor
    if (main.firstChild !== mdPage) main.replaceChildren(mdPage)
  }

  let headSeq = 0
  const updateHead = (route) => {
    const seq = ++headSeq
    const op = route.type === 'op' ? (byId.get(route.id) ?? null) : null
    const page = route.type === 'page' ? (pageBySlug.get(route.id) ?? null) : null
    applyHead(headFor({ type: route.type, op, page }, model))
    if (!page) return
    loadDocsPageSource(page)
      .then(({ text, format }) => {
        if (seq === headSeq) applyHead(headFor({ type: 'page', page, text, format }, model))
      })
      .catch(() => {
        // The page view shows the error itself; the title-only head stays.
      })
  }

  const mcpState = {}
  const showWelcome = () => {
    main.replaceChildren(
      welcomeView(model, {
        llmsFullExport,
        llmsTextExport,
        mcp: mcpContext(),
        specDownload,
        notify: showToast,
        logoUrl: branding.logoUrl,
        scenarios: configScenarios,
        scenariosResolved: configScenariosReady,
        ops: byId,
        mostUsed: topOperations(historyEntries, { specId: historyStore.specId }),
        onBuildSetupLink: envStore.locked ? null : openSetupBuilder,
        mcpState,
        onMcpState: (patch) => Object.assign(mcpState, patch),
      }),
    )
  }

  let panelHasOp = false
  const showOperation = (op, { pager = null, req = null, anchor = null, intro = null } = {}) => {
    const isWebhook = op.kind === 'webhook'
    doc.pager = pager ?? { prev: null, next: null }
    currentOpId = op.id
    // Before `loadRequest`: a hidden panel skips reading its past calls.
    syncPanels(isWebhook ? 'webhook' : 'tryit')
    doc.changes = changesFor(op.id)
    doc.recentCalls = metricsOf(op.id)
    doc.operation = op
    // The document's root `security` covers calls to the API, not webhooks.
    doc.security = isWebhook
      ? applicableSchemes({ securitySchemes: model.securitySchemes, security: [] }, op)
      : applicableSchemes(model, op)
    if (isWebhook) {
      webhookSim.operation = op
    } else {
      let request = null
      if (pendingStep?.opId === op.id) {
        request = pendingStep.request
        pendingStep = null
      } else if (req) {
        request = decodeShareState(req)
      }
      const carriesState =
        request !== null ||
        pendingHistoryEntry?.opId === op.id ||
        (!stepController.active && pendingDraft?.opId === op.id)
      // Anchor routes load the panel synchronously: its later push would shift the section just
      // scrolled to.
      if (!carriesState && !panelHasOp && !anchor) {
        let loaded = false
        const load = () => {
          if (loaded) return
          loaded = true
          pendingPanelLoad = null
          if (currentOpId === op.id) tryIt.loadRequest({ op, request: null })
        }
        pendingPanelLoad = load
        // The plain timer is the backstop: requestAnimationFrame does not fire in a hidden tab.
        requestAnimationFrame(() => setTimeout(load, 0))
        setTimeout(load, 150)
      } else {
        tryIt.loadRequest({ op, request })
        if (pendingHistoryEntry?.opId === op.id) {
          tryIt.loadEntry(pendingHistoryEntry)
          pendingHistoryEntry = null
        }
        if (!stepController.active && pendingDraft?.opId === op.id) {
          tryIt.restoreDraft(pendingDraft)
          pendingDraft = null
        }
      }
      panelHasOp = true
    }
    if (intro) main.replaceChildren(intro, doc)
    else if (main.firstChild !== doc || main.childNodes.length > 1) main.replaceChildren(doc)
    doc.anchor = anchor
  }

  const showFirstCall = () =>
    showOperation(firstCallOp, {
      intro: firstCallIntro(firstCallOp, {
        hasAuth: applicableSchemes(model, firstCallOp).schemes.length > 0,
      }),
    })

  startRouter((route) => {
    const arriving = takeSetupLink()
    if (arriving) previewSetupLink(arriving)
    if (specsConfig.multi) {
      if (route.specId && route.specId !== activeSpec.id) {
        if (specsConfig.specs.some((s) => s.id === route.specId)) {
          writePref('spec.selected', route.specId)
          window.location.reload()
          return
        }
        window.history.replaceState(null, '', homeHash())
        route = emptyRoute(activeSpec.id)
      }
    }
    nav.route = route
    markSpecHome(bar, route.type === null || (route.type === 'page' && route.id === homePage?.slug))
    if (editingStep && !(route.type === 'op' && route.id === editingStep.opId)) endStepEditing()
    // Reset scroll before the view swap: writing `scrollTop` flushes layout, which is costly once
    // the new tree is in.
    closePanels()
    tryItAside.scrollTop = 0
    if (!route.anchor) {
      main.scrollTop = 0
      columns.scrollTop = 0
    }
    currentOpId = null
    currentScenarioId = null
    auditVisible = route.type === 'audit'
    if (route.type === 'op') {
      const op = byId.get(route.id)
      if (op) {
        const navIndex = navOrder.indexOf(op.id)
        showOperation(op, {
          pager: {
            prev: navIndex > 0 ? byId.get(navOrder[navIndex - 1]) : null,
            next: navIndex >= 0 ? (byId.get(navOrder[navIndex + 1]) ?? null) : null,
          },
          req: route.req,
          anchor: route.anchor,
        })
      } else {
        syncPanels('none')
        showNotFound(t('doc.opNotFound'))
      }
    } else if (route.type === 'scenario' || route.type === 'scenario-import') {
      syncPanels('none')
      if (!scenariosEnabled) showNotFound(t('scenario.notFound'))
      else if (route.type === 'scenario') showScenario(route.id)
      else showImport(route.data)
    } else if (route.type === 'audit') {
      syncPanels('none')
      if (auditEnabled) showAudit()
      else showNotFound(t('audit.disabled'))
    } else if (route.type === 'page') {
      syncPanels('none')
      const page = pageBySlug.get(route.id)
      if (page) showDocsPage(page, route.anchor)
      else showNotFound(t('doc.pageNotFound'))
    } else if (route.type === 'first-call') {
      if (firstCallOp) showFirstCall()
      else {
        syncPanels('none')
        showNotFound(t('firstCall.unavailable'))
      }
    } else if (route.type === 'overview') {
      syncPanels('none')
      showWelcome()
    } else {
      syncPanels('none')
      if (homePage) showDocsPage(homePage, route.anchor)
      else showWelcome()
    }
    revealStepper()
    updateHead(route)
  })

  if (setupPayload) previewSetupLink(setupPayload)

  return layout
}

const hostCredentials = new HostCredentials()
installHostApi(hostCredentials)

function installHostApi(host) {
  if (window.apidoc) {
    console.warn('[api-doc] window.apidoc already exists — keeping the existing object')
    return
  }
  const api = {
    registerCredentialsProvider: (fn) => host.registerProvider(fn),
    setCredentials: (map) => host.set(map),
    clearCredentials: () => host.clear(),
  }
  window.apidoc = api
  document.dispatchEvent(new CustomEvent('apidoc:ready', { detail: api }))
}

function takeSetupLink() {
  const { payload, scrubbedHash } = parseSetupLink(window.location.hash)
  if (payload) window.history.replaceState(null, '', scrubbedHash)
  return payload
}

async function boot() {
  const setupPayload = takeSetupLink()

  const rootConfig = readHostConfig()

  if (rootConfig.seo.index === false) applyNoIndex()

  let specsConfig = null
  let specsError = null
  try {
    specsConfig = normalizeSpecsConfig(rootConfig.openapi)
  } catch (err) {
    specsError = err
  }

  let activeSpec = specsConfig?.specs[0] ?? null
  if (specsConfig?.multi) {
    const activeId = resolveActiveSpecId(specsConfig, [
      pendingOAuthSpecId(),
      parseHash(window.location.hash).specId,
      readPref('spec.selected'),
    ])
    activeSpec = specsConfig.specs.find((s) => s.id === activeId)
    setRouteSpecId(activeId)
    setSpecScope(activeId)
  }

  const docsSources = loadDocsSources({
    root: rootConfig.docsPages,
    spec: activeSpec?.docsPages,
  })

  const announcementSources = loadAnnouncementSources({
    root: rootConfig.announcements,
    spec: activeSpec?.announcements,
  })

  let config = rootConfig
  if (activeSpec) {
    const resolved = resolveSpecConfig(rootConfig, activeSpec, { multi: specsConfig.multi })
    config = resolved.config
    for (const warning of [...specsConfig.warnings, ...resolved.warnings])
      console.warn('[api-doc]', warning)
  }

  // The no-op catch prevents an unhandled rejection before the real `await` below.
  let loadPromise = null
  if (!specsError && activeSpec && (activeSpec.spec || activeSpec.url)) {
    const options = {
      hide: config.openapi.hide,
      overlays: config.openapi.overlays,
      userOverlay: config.openapi.userOverlay,
    }
    if (!activeSpec.spec && prefetchedSchema?.url === activeSpec.url) {
      options.response = prefetchedSchema.response
      options.body = prefetchedSchema.body
    }
    loadPromise = activeSpec.spec
      ? loadInlineApiModel(activeSpec.spec, options)
      : loadApiModel(activeSpec.url, options)
    loadPromise.catch(() => {})
  }

  injectCustomThemes(rootConfig.theme.custom, config.theme.available, cssLink)

  const themeConfig = { available: config.theme.available, fallback: config.theme.default }
  document.documentElement.dataset.theme = resolveInitialTheme(themeConfig)
  followSystemTheme(themeConfig)

  const language = resolveInitialLanguage({
    available: config.language.available,
    fallback: config.language.default,
  })
  if (language !== 'en') await setLanguage(language)
  document.documentElement.lang = currentLanguage()

  const root = el('div')
  document.body.append(root)

  if (specsError) {
    console.error(
      '[api-doc]',
      specsError instanceof SpecConfigError ? specsError.message : specsError,
    )
    root.replaceChildren(errorView(t('app.invalidSpecs')))
    return
  }

  if (!activeSpec.url && !activeSpec.spec) {
    root.replaceChildren(errorView(t('app.noSchemaUrl')))
    return
  }
  root.replaceChildren(loadingView())
  try {
    const [loaded, docs, news] = await Promise.all([loadPromise, docsSources, announcementSources])
    if (docs) {
      const warnings = []
      config = { ...config, docsPages: mergeDocsPages(docs.root, docs.spec, warnings) }
      for (const warning of warnings) console.warn('[api-doc]', warning)
    }
    if (news) config = { ...config, announcements: [...news.root, ...news.spec] }
    root.replaceChildren(
      appLayout(loaded, config, specsConfig, activeSpec, {
        docsError: docs?.error ?? null,
        setupPayload,
      }),
    )
  } catch (err) {
    console.error('[api-doc]', err, err?.detail?.cause ?? '')
    root.replaceChildren(errorView(loadErrorMessage(err), loadErrorProblems(err), { retry: true }))
  }
}

boot()

let auditModule = null
function loadAudit() {
  auditModule ??= import(
    /* @vite-ignore */ new URL(/* @vite-ignore */ './audit.js', import.meta.url).href
  ).then(
    (module) => {
      extendEnglish(module.strings)
      return module
    },
    (err) => {
      auditModule = null
      throw err
    },
  )
  return auditModule
}
