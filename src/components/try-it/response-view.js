import { envBadgeClass } from '../../env/colors.js'
import { t } from '../../i18n/index.js'
import { displayableExample } from '../../openapi/examples.js'
import { sampleValue } from '../../openapi/sample.js'
import { isXmlMedia, xmlSample } from '../../openapi/sample-xml.js'
import { linkTabPanel, scrollBlock, wireTablist } from '../a11y.js'
import { el, text } from '../dom.js'
import { detailsDropdown } from '../dropdown.js'
import { CARET_SVG, HISTORY_SVG, RESTORE_SVG } from '../icons.js'
import { insightStrip } from '../insight-strip.js'
import { highlightSource, prettyJson } from '../markdown.js'
import { statusColorClass } from '../method-colors.js'
import {
  STATUS_DOT,
  STATUS_PILL,
  alertBox,
  copyIconButton,
  headersView,
  panelToggleButton,
  responseBody,
  runTime,
} from './view-bits.js'

const RUN_LIMIT = 20

const DIAGNOSIS = {
  offline: { label: 'tryit.diag.offline', hint: 'tryit.diag.offlineHint' },
  'mixed-content': { label: 'tryit.diag.mixedContent', hint: 'tryit.diag.mixedContentHint' },
  cors: { label: 'tryit.diag.cors', hint: 'tryit.diag.corsHint' },
  corsProxyOff: { label: 'tryit.diag.cors', hint: 'tryit.diag.corsHintProxyOff' },
  corsProxied: { label: 'tryit.diag.corsProxied', hint: 'tryit.diag.corsProxiedHint' },
  unreachable: { label: 'tryit.diag.unreachable', hint: 'tryit.diag.unreachableHint' },
}

export function createResponseView({
  host,
  op,
  history,
  envStore,
  proxyUrl,
  proxyOn,
  container,
  onOpenHistory,
  snapshotDraft,
  loadEntry,
  restoreDraft,
  sendStored,
}) {
  let runs = []

  let shownRunStamp = null

  let lastRendered = null

  let exampleControls = null

  let pendingFlash = null

  let draft = null

  let runSlot = null

  // The runs bar stays outside the mockup, whose `overflow-hidden` would crop its menu.
  function setResponseView(node) {
    pendingFlash = null
    container().replaceChildren(...[buildRunSlot(), node].filter(Boolean))
  }

  function buildRunSlot() {
    runSlot = el('span', 'inline-flex')
    fillRunSlot()
    return el('div', 'flex justify-end', runSlot)
  }

  function fillRunSlot() {
    const slot = runSlot
    if (!slot) return
    if (!runs.length) {
      slot.replaceChildren()
      return
    }
    const icon = el('span', 'inline-flex')
    icon.innerHTML = HISTORY_SVG
    const caret = el('span', 'inline-flex')
    caret.innerHTML = CARET_SVG
    const summary = el(
      'summary',
      'btn btn-xs gap-1',
      icon,
      text(t('tryit.runs', { n: runs.length })),
      caret,
    )
    summary.title = t('tryit.runsTitle')
    const menu = el(
      'ul',
      'dropdown-content menu menu-xs z-10 w-72 max-h-72 flex-nowrap overflow-y-auto rounded-box border border-base-300 bg-base-100 p-1 text-base-content shadow-lg',
    )
    const { details, close } = detailsDropdown('dropdown-end', summary, menu)
    details.dataset.runSelector = ''
    const fillMenu = () => {
      menu.replaceChildren(...runs.map((run, i) => el('li', '', runItem(run, close, i === 0))))
      const openHistory = onOpenHistory()
      if (!openHistory) return
      const all = el(
        'button',
        'rounded-none border-t border-base-200 text-subtle',
        text(t('tryit.runsAll')),
      )
      all.type = 'button'
      all.addEventListener('click', () => {
        close()
        openHistory(op().id)
      })
      menu.append(el('li', '', all))
    }
    details.addEventListener('toggle', () => {
      if (details.open) fillMenu()
    })
    fillMenu()
    slot.replaceChildren(details)
  }

  function runItem(run, close, latest) {
    const failed = !run.response
    const btn = el(
      'button',
      'flex items-center gap-2',
      latest ? el('span', 'badge badge-primary badge-xs', text(t('tryit.runLatest'))) : null,
      el('span', 'text-[11px] text-subtle', text(runTime(run.timestamp))),
      el(
        'span',
        `font-mono text-[11px] font-bold ${failed ? 'text-error' : statusColorClass(run.response.status)}`,
        text(failed ? t('history.filter.error') : String(run.response.status)),
      ),
      failed ? null : el('span', 'text-[11px] text-faint', text(`${run.durationMs} ms`)),
      run.envName
        ? el(
            'span',
            `badge badge-xs ms-auto max-w-24 truncate ${envBadgeClass(envStore().colorOfName(run.envName))}`,
            text(run.envName),
          )
        : null,
    )
    btn.type = 'button'
    btn.title = new Date(run.timestamp).toLocaleString()
    if (run.timestamp === shownRunStamp) btn.classList.add('menu-active')
    btn.addEventListener('click', () => {
      close()
      showRun(run)
    })
    return btn
  }

  function showRun(run) {
    draft ??= snapshotDraft()
    loadEntry(run)
    renderRun(run)
  }

  function renderRun(run) {
    if (run.response) renderResponse(run, { archived: true })
    else renderNetworkError(run, run.request?.url ?? '', { archived: true })
  }

  function archivedLabel(entry) {
    return entry.envName ? `${t('tryit.runArchived')} · ${entry.envName}` : t('tryit.runArchived')
  }

  function restoreDraftButton(className) {
    const icon = el('span', 'shrink-0')
    icon.innerHTML = RESTORE_SVG
    icon.setAttribute('aria-hidden', 'true')
    const btn = el('button', `${className} gap-1`, icon, text(t('tryit.runRestore')))
    btn.type = 'button'
    btn.addEventListener('click', () => {
      // Cleared before the render, or the next view would still offer to restore it.
      const set = draft
      draft = null
      restoreDraft(set)
    })
    return btn
  }

  function renderNetworkError(entry, requestedUrl, { archived = false } = {}) {
    lastRendered = { entry, requestedUrl, archived }
    shownRunStamp = entry.timestamp
    const facts = el(
      'div',
      'flex flex-col gap-1',
      el('span', 'font-bold', text(t('tryit.networkFail'))),
      el('code', 'font-mono break-all', text(entry.error)),
      el(
        'code',
        'font-mono break-all text-quiet',
        text(`${entry.method.toUpperCase()} ${requestedUrl} — ${entry.durationMs} ms`),
      ),
    )
    const factsBox = el('div', 'alert alert-error text-xs py-2 items-start', facts)
    factsBox.setAttribute('role', 'alert')
    const verdict = diagnosisBox(entry.diagnosis)
    const messages = [factsBox, verdict ?? alertBox('alert-info', t('tryit.networkFailHelp'))]
    if (!verdict && proxyUrl() && !proxyOn()) {
      messages.push(alertBox('alert-info', t('tryit.corsProxyHint')))
    }
    if (op().responses?.length) {
      const btn = el('button', 'btn btn-sm btn-outline self-start', text(t('tryit.showExample')))
      btn.type = 'button'
      btn.addEventListener('click', () => renderExample())
      messages.push(btn)
    }
    if (archived) {
      messages.unshift(
        el(
          'div',
          'flex flex-wrap items-center gap-2',
          el('span', 'badge badge-ghost badge-sm', text(archivedLabel(entry))),
          draft ? restoreDraftButton('btn btn-xs btn-accent') : null,
        ),
      )
    }
    setResponseView(el('div', 'flex flex-col gap-2', ...messages))
  }

  function diagnosisBox(diagnosis) {
    const keys = diagnosisKeys(diagnosis)
    if (!keys) return null
    const box = el(
      'div',
      'alert alert-info text-xs py-2 items-start',
      el(
        'div',
        'flex flex-col gap-1',
        el('span', 'font-bold', text(t(keys.label))),
        el('span', '', text(t(keys.hint))),
        el('span', 'text-quiet', text(t('tryit.diag.note'))),
      ),
    )
    box.setAttribute('role', 'alert')
    return box
  }

  function diagnosisKeys(diagnosis) {
    if (!diagnosis) return null
    const { verdict, proxied } = diagnosis
    if (verdict !== 'cors') return DIAGNOSIS[verdict]
    if (proxied) return DIAGNOSIS.corsProxied
    return proxyUrl() && !proxyOn() ? DIAGNOSIS.corsProxyOff : DIAGNOSIS.cors
  }

  function renderLastRendered() {
    const { entry, requestedUrl, archived } = lastRendered
    if (entry.response) renderResponse(entry, { archived })
    else renderNetworkError(entry, requestedUrl, { archived })
  }

  function renderExample() {
    const responses = op().responses ?? []
    exampleControls = null
    shownRunStamp = null
    if (!responses.length) {
      setResponseView(null)
      return
    }
    const header = el(
      'div',
      'flex flex-wrap items-center gap-2 px-3 py-1.5 border-b border-white/10',
      el('span', 'text-label uppercase text-white/60', text(t('tryit.response'))),
      el('span', 'text-[11px] text-white/60 italic', text(t('doc.example'))),
      lastRendered ? panelToggleButton(t('tryit.showActual'), () => renderLastRendered()) : null,
    )
    const pills = el('div', 'flex items-center gap-1')
    const panel = el('div')

    let shownText = ''
    const renderOne = (response) => {
      const mt =
        response.contents?.find((c) => /json/i.test(c.mediaType ?? '')) ?? response.contents?.[0]
      let value
      const xml = mt ? isXmlMedia(mt.mediaType) : false
      if (mt) {
        const declared = displayableExample(mt.examples)
        value = declared
          ? declared.value
          : xml
            ? xmlSample(mt.itemSchema ?? mt.schema, { forResponse: true }) || undefined
            : sampleValue(mt.itemSchema ?? mt.schema, { forResponse: true })
      }
      if (mt && value !== undefined) {
        shownText = typeof value === 'string' ? value : JSON.stringify(value, null, 2)
        const code = el(
          'code',
          `hljs ${xml ? 'language-xml' : 'language-json'} text-xs whitespace-pre`,
        )
        code.textContent = shownText
        // Highlighted in a later task: on a large example it takes about 35 ms and would delay
        // opening the endpoint.
        if (typeof value !== 'string' || xml) {
          const source = shownText
          setTimeout(() => {
            if (code.isConnected && code.textContent === source)
              code.innerHTML = highlightSource(source, xml ? 'xml' : 'json')
          })
        }
        panel.replaceChildren(
          scrollBlock(
            el('pre', 'p-3 text-xs overflow-x-auto max-h-80 overflow-y-auto', code),
            t('a11y.scrollable.code'),
          ),
        )
      } else {
        shownText = ''
        panel.replaceChildren(
          el('p', 'p-3 text-xs text-white/50', text(response.description ?? '')),
        )
      }
    }

    const colorOf = new Map()
    const activatePill = (response, pill) => {
      for (const sibling of pills.children) {
        sibling.classList.remove(...colorOf.get(sibling).split(' '))
        sibling.classList.add(...STATUS_PILL.muted.split(' '))
        sibling.setAttribute('aria-pressed', 'false')
      }
      pill.classList.remove(...STATUS_PILL.muted.split(' '))
      pill.classList.add(...colorOf.get(pill).split(' '))
      pill.setAttribute('aria-pressed', 'true')
      renderOne(response)
    }
    const controls = new Map()
    responses.forEach((response, i) => {
      const family = String(response.status)[0]
      const pillColor = STATUS_PILL[family] ?? STATUS_PILL.default
      const pill = el(
        'button',
        `cursor-pointer inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-mono font-bold ${i === 0 ? pillColor : STATUS_PILL.muted}`,
        el('span', `size-1.5 rounded-full shrink-0 ${STATUS_DOT[family] ?? STATUS_DOT.default}`),
        text(String(response.status)),
      )
      pill.type = 'button'
      pill.title = response.description || String(response.status)
      colorOf.set(pill, pillColor)
      pill.setAttribute('aria-pressed', String(i === 0))
      pill.addEventListener('click', () => {
        activatePill(response, pill)
        host.dispatchEvent(
          new CustomEvent('tryit-response-status', {
            bubbles: true,
            detail: { status: String(response.status) },
          }),
        )
      })
      controls.set(String(response.status), () => activatePill(response, pill))
      pills.append(pill)
    })
    exampleControls = controls
    header.append(
      el(
        'div',
        'ms-auto flex items-center gap-1',
        pills,
        copyIconButton(() => shownText),
      ),
    )
    renderOne(responses[0])
    setResponseView(el('div', 'api-code-panel overflow-hidden mt-1', header, panel))
  }

  function renderResponse(entry, { archived = false, fresh = false } = {}) {
    lastRendered = { entry, requestedUrl: null, archived }
    shownRunStamp = entry.timestamp
    const { response, durationMs } = entry
    const pill = STATUS_PILL[String(response.status)[0]] ?? STATUS_PILL.default
    const statusPill = el(
      'span',
      `rounded-full px-2 py-0.5 text-[11px] font-mono font-bold ${pill}`,
      text(`${response.status} ${response.statusText ?? ''}`.trim()),
    )
    const header = el(
      'div',
      'flex flex-wrap items-center gap-2 px-3 py-1.5 border-b border-white/10',
      el('span', 'text-label uppercase text-white/60', text(t('tryit.response'))),
      statusPill,
      el('span', 'text-[11px] text-white/50', text(t('tryit.duration', { ms: durationMs }))),
      entry.truncatedResponse
        ? el('span', 'text-[11px] text-white/50', text(t('history.truncated')))
        : null,
      op().responses?.length
        ? panelToggleButton(t('tryit.showExample'), () => renderExample())
        : null,
    )
    if (archived) {
      header.append(
        ...[
          el(
            'span',
            'rounded-full bg-white/10 px-2 py-0.5 text-[11px] text-white/70',
            text(archivedLabel(entry)),
          ),
          draft ? restoreDraftButton('btn btn-xs btn-accent border-0 shadow-md') : null,
        ].filter(Boolean),
      )
    }

    const panel = el('div')
    const views = {
      pretty: () => {
        const pretty = prettyJson(response.body)
        return responseBody(pretty ?? response.body, pretty !== null)
      },
      raw: () => responseBody(response.body, false),
      headers: () => headersView(response.headers),
    }
    const tabDefs = [
      ['pretty', t('tryit.pretty')],
      ['raw', t('tryit.raw')],
      ['headers', t('tryit.respHeaders')],
    ]
    const tabsBox = el('div', 'flex items-center gap-1')
    tabsBox.setAttribute('role', 'tablist')
    let currentView = 'pretty'
    const tabs = tabDefs.map(([, label]) => {
      const tab = el(
        'button',
        'btn btn-ghost btn-xs text-white/70 hover:text-white hover:bg-white/10 border-0',
        text(label),
      )
      tab.type = 'button'
      tabsBox.append(tab)
      return tab
    })
    const show = (index) => {
      for (const sibling of tabs) {
        sibling.classList.remove('bg-white/15', 'text-white')
        sibling.classList.add('text-white/70')
      }
      tabs[index].classList.add('bg-white/15', 'text-white')
      tabs[index].classList.remove('text-white/70')
      activate(index)
      currentView = tabDefs[index][0]
      panel.replaceChildren(views[currentView]())
    }
    const activate = wireTablist(tabsBox, tabs, show)
    linkTabPanel(tabs, panel)
    const visibleText = () => {
      if (currentView === 'headers') {
        return (response.headers ?? []).map(([name, value]) => `${name}: ${value}`).join('\n')
      }
      if (currentView === 'raw') return response.body ?? ''
      return prettyJson(response.body) ?? response.body ?? ''
    }
    header.append(
      el('div', 'ms-auto flex items-center gap-1', tabsBox, copyIconButton(visibleText)),
    )
    show(0)

    const strip = insightStrip(entry, {
      surface: 'panel',
      live: !archived,
      send: sendStored,
    })
    setResponseView(el('div', 'api-code-panel overflow-hidden mt-1', header, strip, panel))
    // After `setResponseView`, which resets it.
    if (fresh) pendingFlash = statusPill
  }

  return {
    renderExample,
    renderResponse,
    renderNetworkError,

    networkFailAnnouncement(entry) {
      const keys = diagnosisKeys(entry.diagnosis)
      return keys ? `${t('tryit.networkFail')} ${t(keys.label)}` : t('tryit.networkFail')
    },

    showExample(status) {
      exampleControls?.get(String(status))?.()
    },

    flashFreshStatus() {
      pendingFlash?.classList.add('api-status-flash')
      pendingFlash = null
    },

    async refreshRuns() {
      const store = history()
      if (!store || !op()) return
      if (!host.isConnected || host.classList.contains('hidden')) return
      const opId = op().id
      let entries
      try {
        entries = await store.list()
      } catch (err) {
        console.error('[api-doc] history read failed:', err)
        return
      }
      if (op()?.id !== opId) return
      // An unscoped `list()` mixes specs, and two of them can share an opId.
      const specId = store.specId
      runs = entries
        .filter((e) => e.opId === opId && (specId == null || e.specId === specId))
        .slice(0, RUN_LIMIT)
      if (runSlot?.isConnected) fillRunSlot()
      else renderExample()
    },

    resetForOp() {
      draft = null
      runs = []
    },

    forgetLastRendered() {
      lastRendered = null
    },

    clearDraft() {
      draft = null
    },
  }
}
