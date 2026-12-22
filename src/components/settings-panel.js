import { t } from '../i18n/index.js'
import {
  checkUserOverlay,
  clearUserOverlay,
  formatUserOverlay,
  parseUserOverlay,
  readUserOverlay,
  saveUserOverlay,
  USER_OVERLAY_INVALID_JSON,
  USER_OVERLAY_MAX_BYTES,
  USER_OVERLAY_SKELETON,
  userOverlayFilename,
  userOverlayOrigin,
} from '../openapi/user-overlay.js'
import { auditHash } from '../router.js'
import { eraseEverything, storageInventory } from '../storage/maintenance.js'
import { announce, modalDismiss, openModal } from './a11y.js'
import { copyTextButton } from './copy-button.js'
import { el, icon, text } from './dom.js'
import { downloadText } from './download.js'
import { CHECK_SVG_SM_BOLD } from './icons.js'
import { markdownInline } from './markdown.js'

const BYTE_UNITS = [
  ['GB', 1024 ** 3],
  ['MB', 1024 ** 2],
]

function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) return null
  for (const [unit, size] of BYTE_UNITS) {
    if (bytes >= size) return `${(bytes / size).toFixed(1)} ${unit}`
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}

function formatSmallBytes(bytes) {
  return bytes < 1024 ? `${bytes} B` : formatBytes(bytes)
}

class SettingsPanel extends HTMLElement {
  #dialog = null
  #body = null
  #inventory = []
  #diagnostics = {}
  #counts = new Map()
  #audit = false
  #source = null
  #overlayFromHost = false

  set stores(stores) {
    this.#inventory = storageInventory(stores)
  }

  set diagnostics(info) {
    this.#diagnostics = info ?? {}
  }

  set audit(enabled) {
    this.#audit = enabled === true
  }

  set schemaSource(source) {
    this.#source = source ?? null
  }

  open({ focus = null } = {}) {
    this.#renderBody()
    openModal(this.#dialog, {
      focus: focus === 'user-overlay' ? this.#body.querySelector('[data-user-overlay]') : null,
    })
    this.#refreshCounts()
  }

  connectedCallback() {
    const { backdrop, dismiss } = modalDismiss({
      backdropLabel: t('settings.close'),
      closeLabel: t('settings.close'),
    })
    this.#body = el('div')
    this.#dialog = el(
      'dialog',
      'modal',
      el('div', 'modal-box max-w-2xl', dismiss, this.#body),
      backdrop,
    )
    this.replaceChildren(this.#dialog)
  }

  #renderBody() {
    this.#overlayFromHost = userOverlayOrigin() === 'host'
    this.#body.replaceChildren(
      el(
        'div',
        'flex flex-col gap-6',
        el(
          'header',
          'flex flex-col gap-1 pe-8',
          el('h3', 'text-lg font-bold', text(t('settings.title'))),
          el('p', 'text-sm text-subtle', text(t('settings.intro'))),
        ),
        this.#auditSection(),
        this.#storageSection(),
        this.#diagnosticsSection(),
        this.#userOverlaySection(),
        this.#dangerSection(),
      ),
    )
  }

  #auditSection() {
    if (!this.#audit) return null
    const button = el('button', 'btn btn-sm btn-outline self-start', text(t('audit.open')))
    button.type = 'button'
    button.dataset.auditOpen = ''
    button.addEventListener('click', () => {
      this.#dialog.close()
      window.location.hash = auditHash()
    })
    return el(
      'section',
      'flex flex-col gap-2',
      el('h4', 'font-bold text-sm', text(t('audit.title'))),
      el('p', 'text-xs text-subtle', text(t('audit.settings.hint'))),
      button,
    )
  }

  #storageSection() {
    const rows = this.#inventory.map((row) => this.#storageRow(row))
    return el(
      'section',
      'flex flex-col gap-2',
      el('h4', 'font-bold text-sm', text(t('settings.storage.title'))),
      el('p', 'text-xs text-subtle', text(t('settings.storage.scope'))),
      el(
        'ul',
        'flex flex-col divide-y divide-base-300 border border-base-300 rounded-box',
        ...rows,
      ),
    )
  }

  #storageRow(row) {
    const count = el('span', 'badge badge-ghost badge-sm font-mono shrink-0', text('…'))
    count.dataset.countFor = row.id
    const button = el('button', 'btn btn-xs btn-outline btn-error', text(t('settings.clear')))
    button.type = 'button'
    button.disabled = true
    const action = confirmable(button, {
      onConfirm: () => this.#runClear(row),
      confirmLabel: t('settings.confirm'),
      cancelLabel: t('settings.cancel'),
    })
    const item = el(
      'li',
      'flex items-center gap-3 px-3 py-2',
      el(
        'div',
        'min-w-0 flex-1',
        el(
          'div',
          'flex items-center gap-2',
          el('span', 'text-sm font-medium', text(t(`settings.data.${row.id}`))),
          count,
        ),
        el('p', 'text-xs text-subtle', text(t(`settings.data.${row.id}.hint`))),
      ),
      action,
    )
    item.dataset.dataset = row.id
    return item
  }

  async #refreshCounts() {
    await Promise.all(
      this.#inventory.map(async (row) => {
        let value = 0
        try {
          value = (await row.count()) ?? 0
        } catch (err) {
          console.error('[api-doc] settings: count failed for', row.id, err)
        }
        this.#counts.set(row.id, value)
        this.#applyCount(row.id, value)
      }),
    )
    this.#refreshEstimate()
  }

  #applyCount(id, value) {
    const badge = this.#body.querySelector(`[data-count-for="${id}"]`)
    if (badge) badge.textContent = String(value)
    const button = this.#body.querySelector(`[data-dataset="${id}"] button`)
    if (button) button.disabled = value === 0
  }

  async #runClear(row) {
    try {
      await row.clear()
    } catch (err) {
      console.error('[api-doc] settings: clear failed for', row.id, err)
      announce(t('settings.clearError'))
      return
    }
    announce(t('settings.cleared', { data: t(`settings.data.${row.id}`) }))
    if (row.reload) {
      window.location.reload()
      return
    }
    this.#counts.set(row.id, 0)
    this.#applyCount(row.id, 0)
    this.#refreshEstimate()
  }

  #diagnosticsSection() {
    const list = el('dl', 'grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs')
    for (const [label, value] of this.#diagnosticLines()) {
      list.append(
        el('dt', 'text-subtle whitespace-nowrap', text(label)),
        el('dd', 'font-mono break-all', text(value)),
      )
    }
    const estimate = el('dd', 'font-mono break-all', text('…'))
    estimate.dataset.storageEstimate = ''
    list.append(
      el('dt', 'text-subtle whitespace-nowrap', text(t('settings.diag.storage'))),
      estimate,
    )

    const copy = copyTextButton({
      classes: 'btn btn-xs btn-ghost self-start shrink-0',
      label: t('export.copy'),
      getText: () => this.#diagnosticsText(),
      successClass: 'text-success',
    })

    return el(
      'section',
      'flex flex-col gap-2',
      el(
        'div',
        'flex items-center justify-between gap-2',
        el(
          'div',
          'flex flex-col gap-1',
          el('h4', 'font-bold text-sm', text(t('settings.diag.title'))),
          el('p', 'text-xs text-subtle', text(t('settings.diag.hint'))),
        ),
        copy,
      ),
      list,
      this.#overlayInfos(),
      this.#overlayWarnings(),
    )
  }

  #overlayInfos() {
    const infos = this.#diagnostics.overlays?.infos ?? []
    if (!infos.length) return null
    return el(
      'div',
      'flex flex-col gap-1.5',
      el('span', 'text-xs font-bold text-subtle', text(t('settings.diag.overlayInfo'))),
      el(
        'ul',
        'flex flex-col divide-y divide-base-300 border border-base-300 rounded-box',
        ...infos.map((info) =>
          el(
            'li',
            'flex flex-col gap-1 px-3 py-2',
            el(
              'div',
              'flex flex-wrap items-center gap-2',
              el('span', 'badge badge-xs badge-ghost font-mono shrink-0', text(info.overlay)),
              el(
                'span',
                'text-sm font-medium',
                text(info.title || t('settings.diag.overlayInfoUntitled', info)),
              ),
              this.#userOverlayTag(info.overlay),
            ),
            info.description
              ? el('div', 'text-xs text-subtle', markdownInline(info.description))
              : null,
          ),
        ),
      ),
    )
  }

  #overlayWarnings() {
    const warnings = this.#diagnostics.overlays?.warnings ?? []
    if (!warnings.length) return null
    return el(
      'div',
      'flex flex-col gap-1.5',
      el('span', 'text-xs font-bold text-warning', text(t('settings.diag.overlayWarnings'))),
      el(
        'ul',
        'flex flex-col divide-y divide-warning/20 border border-warning/40 bg-warning/5 rounded-box',
        ...warnings.map((warning) =>
          el(
            'li',
            'flex flex-wrap items-center gap-2 px-3 py-2',
            el('span', 'text-xs break-words', text(overlayWarningText(warning))),
            this.#userOverlayTag(warning.overlay),
          ),
        ),
      ),
    )
  }

  #userOverlayTag(index) {
    const user = this.#diagnostics.overlays?.user
    if (!user || index !== user) return null
    const fromHost = this.#overlayFromHost
    return el(
      'span',
      `badge badge-xs shrink-0 ${fromHost ? 'badge-info' : 'badge-warning'}`,
      text(t(fromHost ? 'settings.diag.hostOverlayTag' : 'settings.diag.userOverlayTag')),
    )
  }

  #diagnosticLines() {
    const info = this.#diagnostics
    const lines = [
      [t('settings.diag.app'), info.appVersion || '—'],
      [t('settings.diag.api'), info.apiVersion || '—'],
      [t('settings.diag.openapi'), info.openapiVersion || '—'],
      [t('settings.diag.schema'), info.schemaUrl || '—'],
    ]
    if (info.convertedFrom) {
      lines.splice(3, 0, [t('settings.diag.converted'), `Swagger ${info.convertedFrom}`])
    }
    if (info.overlays?.count) {
      lines.push([
        t('settings.diag.overlays'),
        t('settings.diag.overlayApplied', {
          count: info.overlays.count,
          actions: info.overlays.actions,
        }),
      ])
    }
    if (info.overlays?.user) {
      lines.push([
        t('settings.diag.userOverlay'),
        t(
          this.#overlayFromHost
            ? 'settings.diag.hostOverlayActive'
            : 'settings.diag.userOverlayActive',
          { overlay: info.overlays.user },
        ),
      ])
    }
    if (info.specId) lines.push([t('settings.diag.spec'), info.specId])
    lines.push(
      [t('settings.diag.theme'), document.documentElement.dataset.theme || '—'],
      [t('settings.diag.language'), document.documentElement.lang || '—'],
    )
    return lines
  }

  async #refreshEstimate() {
    const target = this.#body?.querySelector('[data-storage-estimate]')
    if (!target) return
    target.textContent = (await storageEstimate()) ?? t('settings.diag.unavailable')
  }

  #diagnosticsText() {
    const lines = this.#diagnosticLines().map(([label, value]) => `${label}: ${value}`)
    for (const warning of this.#diagnostics.overlays?.warnings ?? []) {
      lines.push(`${t('settings.diag.overlayWarnings')}: ${overlayWarningText(warning)}`)
    }
    for (const { id } of this.#inventory)
      lines.push(`${t(`settings.data.${id}`)}: ${this.#counts.get(id) ?? 0}`)
    lines.push(`UA: ${navigator.userAgent}`)
    return lines.join('\n')
  }

  #userOverlaySection() {
    const stored = readUserOverlay()
    const fromHost = this.#overlayFromHost
    const editor = el(
      'textarea',
      'block w-full h-48 p-3 bg-base-100 font-mono text-xs resize-y outline-none',
    )
    editor.value = stored ? formatUserOverlay(stored) : USER_OVERLAY_SKELETON
    // Setting `value` leaves the caret at the end, and the header badge opens the panel focused
    // on this field.
    editor.setSelectionRange(0, 0)
    editor.spellcheck = false
    editor.dataset.userOverlay = ''
    editor.setAttribute('aria-label', t('userOverlay.editor'))

    const report = el('div', 'flex flex-col gap-1 text-xs')
    report.dataset.userOverlayReport = ''
    this.#reportIdle(report)

    const check = el('button', 'btn btn-sm btn-outline', text(t('userOverlay.check')))
    check.type = 'button'
    check.dataset.userOverlayCheck = ''
    check.addEventListener('click', () => this.#runCheck(editor.value, report))

    const save = el('button', 'btn btn-sm btn-primary', text(t('userOverlay.save')))
    save.type = 'button'
    save.dataset.userOverlaySave = ''
    save.addEventListener('click', () => this.#runSave(editor.value, report))

    const download = el('button', 'btn btn-sm btn-ghost', text(t('userOverlay.download')))
    download.type = 'button'
    download.dataset.userOverlayDownload = ''
    download.addEventListener('click', () => this.#runDownload(editor.value))

    const state = el('span', '')
    const syncState = () => {
      const parsed = parseUserOverlay(editor.value)
      download.disabled = !parsed.ok
      if (!parsed.ok) {
        state.className = 'badge badge-xs badge-error badge-soft shrink-0'
        state.replaceChildren(
          text(
            parsed.code === USER_OVERLAY_INVALID_JSON
              ? t('userOverlay.notJson')
              : t('userOverlay.notOverlay'),
          ),
        )
        state.removeAttribute('title')
        return
      }
      const bytes = new TextEncoder().encode(JSON.stringify(parsed.document)).length
      const max = formatBytes(USER_OVERLAY_MAX_BYTES)
      state.className =
        bytes > USER_OVERLAY_MAX_BYTES
          ? 'font-mono text-xs text-error shrink-0'
          : 'font-mono text-xs text-subtle shrink-0'
      state.replaceChildren(text(`${formatSmallBytes(bytes)} / ${max}`))
      state.title = t('userOverlay.sizeLabel', { max })
    }
    syncState()
    editor.addEventListener('input', () => {
      syncState()
      this.#reportIdle(report)
    })

    const actions = el(
      'div',
      'flex flex-wrap items-center gap-2 px-3 py-2 border-t border-base-300 bg-base-200',
      check,
      save,
      download,
    )
    if (stored) {
      const clear = el('button', 'btn btn-sm btn-outline btn-error', text(t('userOverlay.clear')))
      clear.type = 'button'
      clear.dataset.userOverlayClear = ''
      const cell = confirmable(clear, {
        onConfirm: () => this.#runClearOverlay(),
        confirmLabel: t('settings.confirm'),
        cancelLabel: t('settings.cancel'),
        className: 'btn btn-sm',
      })
      cell.classList.add('ms-auto')
      actions.append(cell)
    }

    const frame = el(
      'div',
      'rounded-box border border-base-300 overflow-hidden focus-within:border-primary focus-within:ring-1 focus-within:ring-primary',
      el(
        'div',
        'flex items-center justify-between gap-2 px-3 py-1.5 border-b border-base-300 bg-base-200',
        el(
          'span',
          'font-mono text-xs text-subtle truncate',
          text(userOverlayFilename(this.#diagnostics.specId)),
        ),
        state,
      ),
      editor,
      actions,
    )

    return el(
      'section',
      'flex flex-col gap-2',
      el(
        'div',
        'flex items-center justify-between gap-2',
        el('h4', 'font-bold text-sm', text(t('userOverlay.title'))),
        stored
          ? el(
              'span',
              `badge badge-sm badge-soft ${fromHost ? 'badge-info' : 'badge-warning'}`,
              text(t(fromHost ? 'userOverlay.stateHost' : 'userOverlay.stateOn')),
            )
          : el('span', 'badge badge-sm badge-ghost', text(t('userOverlay.stateOff'))),
      ),
      el('p', 'text-xs text-subtle', text(t('userOverlay.hint'))),
      fromHost ? el('p', 'text-xs text-info', text(t('userOverlay.fromHost'))) : null,
      frame,
      report,
    )
  }

  #reportIdle(report) {
    report.replaceChildren(el('p', 'text-subtle', text(t('userOverlay.reportIdle'))))
  }

  #runCheck(value, report) {
    const result = checkUserOverlay(value, this.#source?.() ?? null)
    if (!result.ok) {
      this.#reportError(result, report)
      return
    }
    report.replaceChildren(
      el(
        'div',
        'rounded-box border border-base-300 overflow-hidden',
        el(
          'div',
          'px-3 py-2 border-b border-base-300 bg-base-200 text-subtle',
          text(
            t('userOverlay.checkSummary', {
              actions: result.actions,
              count: result.trace.length,
            }),
          ),
        ),
        el(
          'ul',
          'flex flex-col divide-y divide-base-300',
          ...result.trace.map((entry) => this.#traceLine(entry)),
          ...result.documentWarnings.map((warning) =>
            el('li', 'px-3 py-2 text-warning break-words', text(overlayWarningText(warning))),
          ),
        ),
      ),
    )
  }

  #traceLine(entry) {
    const count =
      entry.matches === null
        ? t('userOverlay.unresolved')
        : t('userOverlay.matches', { matches: entry.matches })
    return el(
      'li',
      'flex flex-col gap-1 px-3 py-2',
      el(
        'div',
        'flex flex-wrap items-center gap-2',
        el('code', 'font-mono break-all min-w-0', text(entry.target || t('userOverlay.noTarget'))),
        el(
          'span',
          entry.applied
            ? 'badge badge-xs badge-success badge-soft shrink-0'
            : 'badge badge-xs badge-ghost shrink-0',
          text(count),
        ),
      ),
      ...entry.warnings.map((warning) =>
        el('p', 'text-warning break-words', text(overlayWarningText(warning))),
      ),
    )
  }

  #runSave(value, report) {
    const result = saveUserOverlay(value)
    if (!result.ok) {
      this.#reportError(result, report)
      return
    }
    announce(t('userOverlay.saved'))
    window.location.reload()
  }

  #runDownload(value) {
    const parsed = parseUserOverlay(value)
    if (!parsed.ok) return
    downloadText(userOverlayFilename(this.#diagnostics.specId), formatUserOverlay(parsed.document))
  }

  #runClearOverlay() {
    clearUserOverlay()
    announce(t('userOverlay.cleared'))
    window.location.reload()
  }

  #reportError(result, report) {
    const message = t(`userOverlay.error.${result.code}`, {
      size: formatBytes(result.bytes),
      max: formatBytes(USER_OVERLAY_MAX_BYTES),
    })
    report.replaceChildren(
      el('div', 'alert alert-error alert-soft text-xs', el('span', '', text(message))),
    )
    announce(message)
  }

  #dangerSection() {
    const button = el('button', 'btn btn-sm btn-error', text(t('settings.reset.action')))
    button.type = 'button'
    button.dataset.resetAll = ''
    const action = confirmable(button, {
      onConfirm: () => this.#eraseAll(),
      confirmLabel: t('settings.reset.confirm'),
      cancelLabel: t('settings.cancel'),
      className: 'btn btn-sm btn-error',
    })
    const box = el(
      'div',
      'border border-error/40 rounded-box p-3 flex flex-col gap-2',
      el('p', 'text-sm', text(t('settings.reset.warning'))),
      action,
    )
    return el(
      'section',
      'flex flex-col gap-2',
      el('h4', 'font-bold text-sm text-error', text(t('settings.reset.title'))),
      box,
    )
  }

  async #eraseAll() {
    const failed = await eraseEverything(this.#inventory)
    if (failed.length) {
      console.error('[api-doc] settings: partial reset, failed rows:', failed)
      announce(t('settings.reset.partial'))
    }
    window.location.reload()
  }
}

// Not `window.confirm`: an embedded page can have it suppressed, which reads as a silent "no".
function confirmable(trigger, { onConfirm, confirmLabel, cancelLabel, className = 'btn btn-xs' }) {
  const cell = el('div', 'flex items-center gap-1 shrink-0')
  const reset = () => cell.replaceChildren(trigger)
  trigger.addEventListener('click', () => {
    const yes = el('button', `${className} btn-error`, iconLabel(confirmLabel))
    yes.type = 'button'
    const no = el('button', `${className} btn-ghost`, text(cancelLabel))
    no.type = 'button'
    no.addEventListener('click', () => {
      reset()
      trigger.focus()
    })
    yes.addEventListener('click', () => {
      reset()
      onConfirm()
    })
    cell.replaceChildren(yes, no)
    yes.focus()
  })
  reset()
  return cell
}

function overlayWarningText(warning) {
  const message = t(`overlay.code.${warning.code}`, warning)
  return warning.overlay ? t('overlay.warning', { overlay: warning.overlay, message }) : message
}

function iconLabel(label) {
  const span = el('span', 'inline-flex items-center gap-1')
  span.append(icon(CHECK_SVG_SM_BOLD, 'inline-flex'), text(label))
  return span
}

async function storageEstimate() {
  try {
    const { usage, quota } = (await navigator.storage?.estimate?.()) ?? {}
    const used = formatBytes(usage)
    if (!used) return null
    const total = formatBytes(quota)
    return total ? `${used} / ${total}` : used
  } catch {
    return null
  }
}

if (!customElements.get('settings-panel')) customElements.define('settings-panel', SettingsPanel)
