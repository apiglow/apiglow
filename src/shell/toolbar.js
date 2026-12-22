import { appMenu } from '../components/app-menu.js'
import { el, icon, iconButton, text } from '../components/dom.js'
import { CLOCK_SVG, IMPORT_SVG, WARNING_SVG_SM } from '../components/icons.js'
import { resolveLanguageChoice } from '../components/lang-switcher.js'
import { resolveThemeChoice } from '../components/theme-switcher.js'
import { t } from '../i18n/index.js'
import { diffOperations, FINGERPRINT_FORMAT, fingerprintRun } from '../openapi/diff.js'
import { readSchemaSnapshot, writeSchemaSnapshot } from '../storage/schema-snapshot.js'

// `xl` is measured: below 1280 px a labelled badge squeezes the brand out.
function statusBadge(label) {
  const text_ = el('span', 'hidden truncate xl:inline', text(label))
  text_.dataset.statusLabel = ''
  const button = el(
    'button',
    'btn btn-sm btn-warning btn-soft gap-1.5 min-w-0 shrink-[3] max-xl:btn-square hidden',
    icon(WARNING_SVG_SM, 'shrink-0'),
    text_,
  )
  button.type = 'button'
  button.setAttribute('aria-label', label)
  button.title = label
  return button
}

function createChangelog({ model, nav, doc, byId, snapshotKey, currentOpId, whenIdle }) {
  let schemaChanges = null
  const node = document.createElement('schema-changelog')
  const button = statusBadge(t('changelog.badge'))
  button.addEventListener('click', () => node.open())
  const fingerprints = () =>
    new Promise((resolve) => {
      const run = fingerprintRun(model)
      const step = () => {
        const next = run.next()
        if (next.done) resolve(next.value)
        else whenIdle(step)
      }
      whenIdle(step)
    })
  readSchemaSnapshot(snapshotKey).then(async (previous) => {
    const currentSnapshot = {
      url: snapshotKey,
      format: FINGERPRINT_FORMAT,
      savedAt: Date.now(),
      version: model.info.version,
      operations: await fingerprints(),
    }
    if (!previous || previous.format !== FINGERPRINT_FORMAT) {
      writeSchemaSnapshot(currentSnapshot)
      return
    }
    const diff = diffOperations(previous.operations, currentSnapshot.operations)
    if (diff.empty && previous.version === currentSnapshot.version) return
    node.diff = {
      ...diff,
      oldVersion: previous.version,
      newVersion: currentSnapshot.version,
      since: previous.savedAt,
    }
    node.onFirstOpen = () => writeSchemaSnapshot(currentSnapshot)
    button.classList.remove('hidden')
    schemaChanges = diff.byOp
    nav.changes = schemaChanges
    // Setting `changes` does not render; reassigning `operation` does.
    const opId = currentOpId()
    if (opId && byId.has(opId)) {
      doc.changes = schemaChanges[opId] ?? null
      doc.operation = byId.get(opId)
    }
  })
  return { node, button, changesFor: (opId) => schemaChanges?.[opId] ?? null }
}

export function createToolbar({
  model,
  nav,
  doc,
  byId,
  snapshotKey,
  currentOpId,
  whenIdle,
  historyStore,
  scenarioStore,
  envStore,
  requestCredentials,
  themes,
  themeDefault,
  languages,
  languageDefault,
  diagnostics,
  auditEnabled,
  schemaSource,
  overlayWarnings = [],
  importBaseUrls,
  build,
}) {
  const changelog = createChangelog({
    model,
    nav,
    doc,
    byId,
    snapshotKey,
    currentOpId,
    whenIdle,
  })

  const historyList = document.createElement('request-history-list')
  historyList.history = historyStore
  historyList.envStore = envStore
  historyList.model = model
  historyList.requestCredentials = requestCredentials
  const historyBtn = iconButton('btn btn-sm btn-ghost btn-square', CLOCK_SVG, t('history.open'))
  historyBtn.addEventListener('click', () => historyList.open())

  let themeSwitcher = null
  if (themes.length > 1) {
    themeSwitcher = document.createElement('theme-switcher')
    themeSwitcher.themes = {
      available: themes,
      current: resolveThemeChoice({ available: themes, fallback: themeDefault }),
    }
  }

  let langSwitcher = null
  if (languages.length > 1) {
    langSwitcher = document.createElement('lang-switcher')
    langSwitcher.languages = {
      available: languages,
      current: resolveLanguageChoice({ available: languages, fallback: languageDefault }),
    }
  }

  const settingsPanel = document.createElement('settings-panel')
  settingsPanel.stores = { history: historyStore, scenarios: scenarioStore }
  settingsPanel.diagnostics = diagnostics
  settingsPanel.schemaSource = schemaSource
  for (const warning of overlayWarnings) {
    console.warn('[api-doc] overlay:', warning.code, warning.target ?? warning.url ?? '')
  }
  settingsPanel.audit = auditEnabled

  let userOverlayBtn = null
  if (diagnostics?.overlays?.user) {
    userOverlayBtn = statusBadge(t('userOverlay.badge'))
    userOverlayBtn.classList.remove('hidden')
    userOverlayBtn.dataset.userOverlayBadge = ''
    userOverlayBtn.addEventListener('click', () => settingsPanel.open({ focus: 'user-overlay' }))
  }

  const importDialog = document.createElement('import-dialog')
  importDialog.model = model
  importDialog.baseUrls = importBaseUrls
  const importBtn = iconButton('btn btn-sm btn-ghost btn-square', IMPORT_SVG, t('import.open'))
  importBtn.addEventListener('click', () => importDialog.open())

  const aboutDialog = document.createElement('about-dialog')
  aboutDialog.build = build

  const menu = appMenu({
    themeSwitcher,
    langSwitcher,
    onSettings: () => settingsPanel.open(),
    onAbout: () => aboutDialog.open(),
  })

  return {
    changelog: changelog.node,
    changelogBtn: changelog.button,
    changesFor: changelog.changesFor,
    historyList,
    historyBtn,
    menu,
    settingsPanel,
    userOverlayBtn,
    importDialog,
    importBtn,
    aboutDialog,
  }
}
