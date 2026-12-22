import { envBadgeClass } from '../env/colors.js'
import { redactEntry } from '../export/redact.js'
import { t } from '../i18n/index.js'
import { modalDismiss, openModal, scrollBlock } from './a11y.js'
import { el, text } from './dom.js'
import { exportBar } from './export-bar.js'
import { insightStrip } from './insight-strip.js'
import { highlightSource, prettyJson } from './markdown.js'
import { captureButton } from './scenario-capture.js'
import { stepRequestFromEntry } from '../scenarios/capture.js'
import { canHaveBody, wireMethod } from '../openapi/methods.js'
import { methodBadgeClass, statusColorClass } from './method-colors.js'

const fillDetail = new WeakMap()

class RequestHistoryList extends HTMLElement {
  #history = null
  #envStore = null
  #dialog = null
  #body = null
  #listBox = null
  #filters = { text: '', env: '', opId: '', status: '', scenarioId: '' }
  #redact = true
  onLoadEntry = null
  capture = null
  scenarioName = null
  requestCredentials = 'same-origin'

  set history(history) {
    this.#history = history
    history.addEventListener('change', () => {
      if (this.#dialog?.open) this.#refresh()
    })
  }

  set envStore(store) {
    this.#envStore = store
    store.addEventListener('change', () => {
      if (this.#dialog?.open) this.#renderList()
    })
  }

  set model(model) {
    this.#opGroups = new Map(
      model.groups.flatMap((group) =>
        group.operationIds.map((id) => [id, group.summary ?? group.tag]),
      ),
    )
    this.#opsById = new Map(model.operations.map((op) => [op.id, op]))
  }

  #opGroups = new Map()
  #opsById = new Map()

  #groupLabel(opId) {
    if (!this.#opGroups.has(opId)) return null
    return this.#opGroups.get(opId) ?? t('nav.otherGroup')
  }

  open({ opId = '', stepId = null, scenarioId = '' } = {}) {
    this.#filters = { text: '', env: '', opId, status: '', scenarioId }
    this.#focusStepId = stepId
    this.#refresh({ toolbar: true })
    openModal(this.#dialog)
  }

  #entries = []

  async #refresh({ toolbar = false } = {}) {
    this.#entries = await this.#history.list()
    // Not on a store change: rebuilding the toolbar would take the focus from the search field.
    if (toolbar) this.#renderToolbar()
    this.#renderList()
    await this.#renderRetention()
  }

  #focusStepId = null

  #applyFocus(entries) {
    const stepId = this.#focusStepId
    this.#focusStepId = null
    if (!stepId) return
    const target = entries.find((entry) => entry.scenario?.stepId === stepId) ?? entries[0]
    const row =
      target && this.#listBox.querySelector(`[data-entry-id="${CSS.escape(String(target.id))}"]`)
    if (!row) return
    row.querySelector('input[type="checkbox"]').checked = true
    fillDetail.get(row)?.()
    row.scrollIntoView({ block: 'nearest' })
  }

  close() {
    this.#dialog?.close()
  }

  connectedCallback() {
    const { backdrop, dismiss } = modalDismiss({
      backdropLabel: t('history.close'),
      closeLabel: t('history.close'),
    })
    this.#toolbar = el('div')
    this.#retentionBox = el('p', 'text-xs text-subtle mt-2')
    this.#listBox = el('div', 'mt-3 flex flex-col gap-2')
    this.#body = el(
      'div',
      '',
      el('h3', 'text-lg font-bold mb-2', text(t('history.title'))),
      this.#toolbar,
      this.#retentionBox,
      this.#listBox,
    )
    this.#dialog = el(
      'dialog',
      'modal',
      el('div', 'modal-box w-[95vw] max-w-[100rem] h-[90vh] max-h-[90vh]', dismiss, this.#body),
      backdrop,
    )
    this.replaceChildren(this.#dialog)
  }

  #toolbar = null
  #retentionBox = null

  #renderToolbar() {
    const entries = this.#entries
    const distinct = (key) => [...new Set(entries.map((e) => e[key]).filter(Boolean))]

    const textInput = el('input', 'input input-sm w-40')
    textInput.type = 'search'
    textInput.placeholder = t('history.filter.text')
    textInput.value = this.#filters.text
    textInput.addEventListener('input', () => {
      this.#filters.text = textInput.value.trim().toLowerCase()
      this.#renderList()
    })

    const makeSelect = (allLabel, values, key) => {
      const select = el('select', 'select select-sm w-36')
      select.setAttribute('aria-label', allLabel)
      const all = el('option', '', text(allLabel))
      all.value = ''
      select.append(all)
      for (const value of values) {
        const option = el('option', '', text(value))
        option.value = value
        option.selected = this.#filters[key] === value
        select.append(option)
      }
      select.addEventListener('change', () => {
        this.#filters[key] = select.value
        this.#renderList()
      })
      return select
    }

    const statusSelect = el('select', 'select select-sm w-32')
    statusSelect.setAttribute('aria-label', t('history.filter.allStatus'))
    for (const [value, label] of [
      ['', t('history.filter.allStatus')],
      ['2', '2xx'],
      ['3', '3xx'],
      ['4', '4xx'],
      ['5', '5xx'],
      ['error', t('history.filter.error')],
    ]) {
      const option = el('option', '', text(label))
      option.value = value
      option.selected = this.#filters.status === value
      statusSelect.append(option)
    }
    statusSelect.addEventListener('change', () => {
      this.#filters.status = statusSelect.value
      this.#renderList()
    })

    const redactToggle = el('input', 'toggle')
    redactToggle.type = 'checkbox'
    redactToggle.checked = this.#redact
    redactToggle.addEventListener('change', () => {
      this.#redact = redactToggle.checked
      this.#renderList()
    })

    const clearBtn = el(
      'button',
      'btn btn-sm btn-error btn-outline ms-auto',
      text(t('history.clear')),
    )
    clearBtn.type = 'button'
    clearBtn.addEventListener('click', () => {
      if (window.confirm(t('history.clearConfirm'))) this.#history.clear()
    })

    this.#toolbar.replaceChildren(
      el(
        'div',
        'flex flex-wrap items-center gap-2',
        textInput,
        makeSelect(t('history.filter.allOps'), distinct('opId'), 'opId'),
        makeSelect(t('history.filter.allEnvs'), distinct('envName'), 'env'),
        this.#scenarioSelect(entries),
        statusSelect,
        el('label', 'label text-xs gap-1 cursor-pointer', redactToggle, text(t('history.redact'))),
        clearBtn,
      ),
    )
  }

  // Counts the whole store, not `#entries`: the retention limits ignore the spec `list()` is
  // scoped to.
  async #renderRetention() {
    const { count, oldest } = await this.#history.stats()
    if (!count) {
      this.#retentionBox.replaceChildren()
      return
    }
    const { maxEntries, maxAgeDays } = this.#history.retention
    this.#retentionBox.replaceChildren(
      text(
        t('history.retention', {
          count,
          max: maxEntries,
          days: maxAgeDays,
          date: oldest ? new Date(oldest).toLocaleString() : '—',
        }),
      ),
    )
  }

  #scenarioSelect(entries) {
    const ids = [...new Set(entries.map((entry) => entry.scenario?.id).filter(Boolean))]
    if (!ids.length) return null
    const select = el('select', 'select select-sm w-40')
    const all = el('option', '', text(t('history.filter.allScenarios')))
    all.value = ''
    select.append(all)
    for (const id of ids) {
      const option = el('option', '', text(this.scenarioName?.(id) ?? id))
      option.value = id
      option.selected = this.#filters.scenarioId === id
      select.append(option)
    }
    select.dataset.scenarioFilter = ''
    select.setAttribute('aria-label', t('history.filter.allScenarios'))
    select.addEventListener('change', () => {
      this.#filters.scenarioId = select.value
      this.#renderList()
    })
    return select
  }

  #matches(entry) {
    const f = this.#filters
    if (f.opId && entry.opId !== f.opId) return false
    if (f.scenarioId && entry.scenario?.id !== f.scenarioId) return false
    if (f.env && entry.envName !== f.env) return false
    if (f.status === 'error' && !entry.error) return false
    if (f.status && f.status !== 'error' && String(entry.response?.status ?? '')[0] !== f.status)
      return false
    if (f.text) {
      const haystack = [
        entry.opId,
        entry.method,
        entry.path,
        entry.request?.url,
        entry.envName,
        String(entry.response?.status ?? ''),
        entry.request?.body,
        entry.response?.body,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
      if (!haystack.includes(f.text)) return false
    }
    return true
  }

  #renderList() {
    const entries = this.#entries.filter((e) => this.#matches(e))
    if (entries.length) {
      this.#listBox.replaceChildren(...entries.map((entry) => this.#entryRow(entry)))
      this.#applyFocus(entries)
    } else {
      this.#listBox.replaceChildren(
        el('p', 'text-sm text-subtle py-6 text-center', text(t('history.empty'))),
      )
    }
  }

  #entryRow(entry) {
    const statusLabel = entry.error
      ? t('history.filter.error')
      : String(entry.response?.status ?? '—')
    const statusClass = entry.error ? 'text-error' : statusColorClass(entry.response?.status ?? 0)
    const groupLabel = this.#groupLabel(entry.opId)

    const title = el(
      'div',
      'collapse-title py-2 min-h-0 flex flex-wrap items-center gap-2 text-sm',
      el('span', 'text-xs text-subtle font-mono', text(new Date(entry.timestamp).toLocaleString())),
      groupLabel
        ? el('span', 'text-xs font-semibold text-subtle truncate max-w-40', text(groupLabel))
        : null,
      el('span', methodBadgeClass(entry.method), text(entry.method)),
      el('code', 'font-mono text-xs', text(entry.path ?? entry.opId)),
      el('span', `font-mono text-xs font-bold ${statusClass}`, text(statusLabel)),
      el('span', 'text-xs text-subtle', text(`${entry.durationMs} ms`)),
      entry.envName
        ? el(
            'span',
            `badge badge-xs ${envBadgeClass(this.#envStore?.colorOfName(entry.envName))}`,
            text(entry.envName),
          )
        : null,
      entry.truncatedRequest || entry.truncatedResponse
        ? el('span', 'badge badge-warning badge-outline badge-xs', text(t('history.truncated')))
        : null,
      entry.scenario ? this.#scenarioBadge(entry.scenario) : null,
    )

    const detail = el('div', 'collapse-content flex flex-col gap-2 text-xs')

    const toggle = el('input')
    toggle.type = 'checkbox'
    toggle.setAttribute('aria-label', t('history.toggleEntry'))
    const fill = () => {
      if (detail.childElementCount) return
      detail.append(...this.#entryDetail(entry, statusClass))
    }
    toggle.addEventListener('change', () => toggle.checked && fill())

    const row = el(
      'div',
      'collapse collapse-arrow border border-base-300 bg-base-100',
      toggle,
      title,
      detail,
    )
    row.dataset.entryId = String(entry.id)
    fillDetail.set(row, fill)
    return row
  }

  #entryDetail(entry, statusClass) {
    const shown = this.#redact ? redactEntry(entry) : entry
    return [
      el(
        'div',
        'flex flex-wrap gap-2',
        this.#replayBtn(entry),
        this.#loadBtn(entry),
        this.#captureBtn(entry),
      ),
      el('div', 'border-t border-base-200 pt-2', exportBar(() => entry).element),
      el('h4', 'font-bold uppercase text-subtle mt-1', text(t('history.request'))),
      el('code', 'font-mono break-all', text(`${entry.method.toUpperCase()} ${shown.request.url}`)),
      headersBlock(shown.request.headers),
      shown.request.body ? pre(shown.request.body) : null,
      el('h4', 'font-bold uppercase text-subtle mt-1', text(t('history.response'))),
      entry.response
        ? el(
            'div',
            'flex flex-col gap-1',
            el(
              'span',
              `font-mono font-bold ${statusClass}`,
              text(`${entry.response.status} ${entry.response.statusText ?? ''}`),
            ),
            insightStrip(shown, { surface: 'page' }),
            headersBlock(shown.response.headers),
            shown.response.body ? responseBody(shown.response.body) : null,
          )
        : el(
            'p',
            'text-subtle',
            text(t('history.noResponse')),
            entry.error && entry.error !== 'network'
              ? el('code', 'font-mono break-all block', text(entry.error))
              : null,
          ),
    ].filter(Boolean)
  }

  #scenarioBadge(scenario) {
    const badge = el('span', 'badge badge-info badge-outline badge-xs', text(t('scenario.badge')))
    badge.dataset.scenarioBadge = ''
    const name = this.scenarioName?.(scenario.id)
    if (name) badge.title = name
    return badge
  }

  #replayBtn(entry) {
    const btn = el('button', 'btn btn-xs', text(t('history.replay')))
    btn.type = 'button'
    // Only file names are stored: `request.body` is then a display line, and a replay would send
    // it as the payload.
    const carriesFile =
      !!entry.request?.bodyFile || (entry.request?.form ?? []).some((f) => f.fileName !== undefined)
    if (carriesFile) {
      btn.disabled = true
      btn.title = t('history.replayNeedsFile')
      return btn
    }
    btn.addEventListener('click', async () => {
      btn.disabled = true
      try {
        await this.#replay(entry)
      } finally {
        btn.disabled = false
      }
    })
    return btn
  }

  async #replay(entry) {
    const method = wireMethod(entry.method)
    const copy = {
      ...entry,
      timestamp: Date.now(),
      response: null,
      error: null,
      durationMs: 0,
      headersMs: 0,
    }
    delete copy.id
    const startedAt = performance.now()
    try {
      const response = await fetch(entry.request.url, {
        method,
        headers: entry.request.headers,
        body: canHaveBody(method) && entry.request.body != null ? entry.request.body : undefined,
        credentials: this.requestCredentials,
      })
      copy.headersMs = Math.round(performance.now() - startedAt)
      const body = await response.text()
      copy.durationMs = Math.round(performance.now() - startedAt)
      copy.response = {
        status: response.status,
        statusText: response.statusText,
        headers: [...response.headers.entries()],
        body,
      }
    } catch (err) {
      copy.durationMs = Math.round(performance.now() - startedAt)
      copy.error = `${err?.name ?? 'Error'}: ${err?.message ?? String(err)}`
      console.error('[api-doc] replay failed:', err)
    }
    await this.#history.add(copy)
  }

  #captureBtn(entry) {
    const op = this.#opsById.get(entry.opId)
    if (!this.capture || !op) return null
    return captureButton(
      this.capture,
      () => ({ opId: entry.opId, request: stepRequestFromEntry(entry, op) }),
      {
        classes: 'btn btn-xs btn-primary gap-1',
        dropdownClasses: 'dropdown-bottom',
      },
    )
  }

  #loadBtn(entry) {
    const btn = el('button', 'btn btn-xs', text(t('history.loadInTryIt')))
    btn.type = 'button'
    btn.addEventListener('click', () => {
      this.close()
      this.onLoadEntry?.(entry)
    })
    return btn
  }
}

function headersBlock(headers) {
  const entries = Array.isArray(headers) ? headers : Object.entries(headers ?? {})
  if (!entries.length) return null
  return el(
    'div',
    'flex flex-col',
    ...entries.map(([name, value]) =>
      el(
        'div',
        'break-all',
        el('span', 'font-mono font-semibold', text(name)),
        el('span', 'font-mono text-subtle', text(`: ${value}`)),
      ),
    ),
  )
}

function pre(content) {
  return scrollBlock(
    el(
      'pre',
      'bg-base-200 rounded-box p-2 overflow-x-auto max-h-60 overflow-y-auto',
      el('code', '', text(content)),
    ),
    t('a11y.scrollable.code'),
  )
}

const BODY_COLLAPSE_LINES = 14

function responseBody(raw) {
  const pretty = prettyJson(raw)
  const source = pretty ?? String(raw)
  const code = el('code', pretty === null ? '' : 'hljs language-json')
  if (pretty === null) code.textContent = source
  else code.innerHTML = highlightSource(source, 'json')
  const block = scrollBlock(
    el('pre', 'bg-base-200 rounded-box p-2 overflow-x-auto overflow-y-auto max-h-60', code),
    t('a11y.scrollable.code'),
  )
  if (source.split('\n').length <= BODY_COLLAPSE_LINES) return block

  block.classList.replace('max-h-60', 'max-h-40')
  const toggle = el('button', 'btn btn-xs btn-ghost self-start', text(t('history.showMore')))
  toggle.type = 'button'
  toggle.dataset.bodyToggle = ''
  toggle.addEventListener('click', () => {
    const expanded = block.classList.contains('max-h-40')
    block.classList.replace(
      expanded ? 'max-h-40' : 'max-h-[60vh]',
      expanded ? 'max-h-[60vh]' : 'max-h-40',
    )
    toggle.replaceChildren(text(t(expanded ? 'history.showLess' : 'history.showMore')))
  })
  return el('div', 'flex flex-col gap-1', block, toggle)
}

if (!customElements.get('request-history-list'))
  customElements.define('request-history-list', RequestHistoryList)
