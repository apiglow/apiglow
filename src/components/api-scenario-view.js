import { publishedArazzo, toArazzo } from '../export/arazzo.js'
import { encodeScenarioLink, SHARE_URL_MAX } from '../export/scenario-share.js'
import { t } from '../i18n/index.js'
import { slugify } from '../openapi/model.js'
import { opHash, scenarioImportHash } from '../router.js'
import { activeAssertions } from '../scenarios/evaluate.js'
import {
  encodeScenarioFile,
  needsInteractive,
  scenarioVariables,
  stepReferences,
} from '../scenarios/model.js'
import { pointerToPath } from '../scenarios/pointer.js'
import { summarize } from '../scenarios/runner.js'
import { suggestSources } from '../scenarios/suggest.js'
import { announce } from './a11y.js'
import { writeClipboard } from './copy-button.js'
import { ciPanel } from './ci-panel.js'
import { downloadText } from './download.js'
import { el, keepPlace, text } from './dom.js'
import { detailsDropdown } from './dropdown.js'
import {
  DOTS_SVG,
  DUPLICATE_SVG,
  EXPORT_TRAY_SVG,
  IMPORT_TRAY_SVG,
  OPEN_EXTERNAL_SVG,
  PLAY_STEP_SVG,
  PLAY_SVG,
  REFRESH_SVG,
  TRASH_SVG,
} from './icons.js'
import { markdownBlock } from './markdown.js'
import { methodBadgeClass } from './method-colors.js'
import { stepReportBlock } from './scenario-report.js'
import { stepChainEditor } from './scenario-step-editor.js'

const ICON = {
  run: PLAY_SVG,
  step: PLAY_STEP_SVG,
  export: EXPORT_TRAY_SVG,
  import: IMPORT_TRAY_SVG,
  duplicate: DUPLICATE_SVG,
  delete: TRASH_SVG,
  open: OPEN_EXTERNAL_SVG,
  update: REFRESH_SVG,
}

function icon(name) {
  const span = el('span', 'shrink-0')
  span.innerHTML = ICON[name]
  span.setAttribute('aria-hidden', 'true')
  return span
}

class ApiScenarioView extends HTMLElement {
  #ops = new Map()
  #schemaUrl = ''
  #source = null
  #scenario = null
  #actions = null
  #report = new Map()
  #summary = null
  #running = false
  #proxyOn = false
  #responses = new Map()
  #responsesFor = null
  #openEditors = new Set()
  #editorUi = new Map()
  #warnings = []
  #ci = true
  #ciState = {}
  #recipe = { scenario: null, source: null, document: null }
  #focusStepId = null
  #activeStepId = null

  set focusStep(stepId) {
    this.#focusStepId = stepId ?? null
  }

  set context({ model, schemaUrl = '', ci = true, actions }) {
    this.#ops = new Map([...model.operations, ...(model.webhooks ?? [])].map((op) => [op.id, op]))
    this.#schemaUrl = schemaUrl
    this.#ci = ci
    this.#actions = actions ?? null
  }

  set source(source) {
    this.#source = source
    this.#warnings = source?.warnings ?? []
    if (this.isConnected) this.#show(source.scenario)
  }

  connectedCallback() {
    this.classList.add('block', 'max-w-5xl')
    if (this.#source) this.#show(this.#source.scenario)
  }

  #show(scenario) {
    if (scenario.id !== this.#scenario?.id) {
      this.#report.clear()
      this.#summary = null
      this.#responses = new Map()
      this.#openEditors = new Set()
      this.#editorUi = new Map()
    }
    const focused = this.#focusStepId
    this.#focusStepId = null
    if (focused && scenario.steps.some((step) => step.id === focused)) {
      this.#openEditors = new Set([focused])
      this.#activeStepId = focused
    }
    this.#scenario = scenario
    this.#refresh()
    if (focused) this.#revealStep(focused)
    this.#loadResponses(scenario)
  }

  #revealStep(stepId) {
    const row = this.querySelector(`li[data-step-id="${CSS.escape(stepId)}"]`)
    if (!row) return
    row.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }

  #loadResponses(scenario) {
    if (!this.#actions?.stepResponses || this.#responsesFor === scenario.id) return
    this.#responsesFor = scenario.id
    this.#actions
      .stepResponses(scenario)
      .then((responses) => {
        if (this.#scenario?.id !== scenario.id || !responses?.size) return
        this.#responses = new Map([...responses, ...this.#responses])
        this.#refresh()
      })
      .catch((err) => console.error('[api-doc] scenario responses read failed:', err))
  }

  #refresh() {
    keepPlace(this, () => this.replaceChildren(this.#scenarioView(this.#scenario)))
  }

  #commit(mutate) {
    const next = { ...this.#scenario, steps: [...this.#scenario.steps] }
    mutate(next)
    // Set before the async write: a second edit made meanwhile would start from the old scenario
    // and drop this one.
    this.#scenario = next
    this.#actions?.update(next)
  }

  #scenarioView(scenario) {
    const preview = this.#source?.kind === 'import'
    const local = !preview && scenario.source === 'local'
    const wrap = el('div', 'flex flex-col gap-4')
    wrap.append(preview ? this.#importHeader(scenario) : this.#header(scenario, local))
    const degraded = this.#degradedNotice()
    if (degraded) wrap.append(degraded)
    const description = markdownBlock(scenario.description)
    if (description) wrap.append(description)
    const prerequisites = this.#prerequisites(scenario)
    if (prerequisites) wrap.append(prerequisites)
    if (!scenario.steps.length) {
      const empty = el('div', 'alert alert-info', el('span', '', text(t('scenario.noSteps'))))
      empty.setAttribute('role', 'note')
      wrap.append(empty)
      return wrap
    }
    const automation = this.#ciPanel(scenario, preview)
    if (automation) wrap.append(automation)
    const list = el('ol', 'api-step-rail flex flex-col gap-3')
    for (const [index, step] of scenario.steps.entries()) {
      list.append(this.#stepRow(step, index, scenario, local))
    }
    wrap.append(list)
    const summary = this.#summaryBar()
    if (summary) wrap.append(summary)
    return wrap
  }

  #importHeader(scenario) {
    const accept = el('button', 'btn btn-sm btn-primary', text(t('scenario.import.accept')))
    accept.type = 'button'
    accept.dataset.importAccept = ''
    accept.addEventListener('click', () => this.#actions?.acceptImport(scenario))
    const cancel = el('button', 'btn btn-sm btn-ghost', text(t('scenario.import.cancel')))
    cancel.type = 'button'
    cancel.addEventListener('click', () => this.#actions?.cancelImport())
    const alert = el('div', 'alert alert-info', el('span', '', text(t('scenario.import.question'))))
    alert.setAttribute('role', 'note')
    return el(
      'div',
      'flex flex-col gap-2',
      alert,
      el(
        'div',
        'flex flex-wrap items-center gap-3',
        el('h1', 'text-2xl font-bold', text(scenario.name || t('scenario.untitled'))),
        el(
          'span',
          'text-sm text-subtle',
          text(t('scenario.stepCount', { count: scenario.steps.length })),
        ),
      ),
      el('div', 'flex flex-wrap items-center gap-2', accept, cancel),
    )
  }

  #header(scenario, local) {
    let title
    if (local) {
      title = el('input', 'input input-ghost text-2xl font-bold px-0 w-full max-w-md')
      title.value = scenario.name
      title.setAttribute('aria-label', t('scenario.name'))
      title.addEventListener('change', () =>
        this.#commit((next) => (next.name = title.value.trim())),
      )
    } else {
      title = el('h1', 'text-2xl font-bold', text(scenario.name || t('scenario.untitled')))
    }
    const duplicate = el(
      'button',
      'btn btn-sm btn-outline gap-1.5',
      icon('duplicate'),
      text(t('scenario.duplicate')),
    )
    duplicate.type = 'button'
    duplicate.addEventListener('click', () => this.#actions?.duplicate(scenario))
    let remove = null
    if (local) {
      remove = el(
        'button',
        'btn btn-sm btn-error btn-outline gap-1.5',
        icon('delete'),
        text(t('scenario.delete')),
      )
      remove.type = 'button'
      remove.addEventListener('click', () => {
        if (!window.confirm(t('scenario.deleteConfirm', { name: scenario.name }))) return
        this.#actions?.remove(scenario)
      })
    }
    return el(
      'div',
      'flex flex-col gap-2',
      el(
        'div',
        'flex flex-wrap items-center gap-3',
        title,
        el(
          'span',
          'badge badge-ghost badge-sm',
          text(
            scenario.source === 'config' ? t('scenario.sourceConfig') : t('scenario.sourceLocal'),
          ),
        ),
        this.#warnings.length
          ? el(
              'span',
              'badge badge-warning badge-sm',
              text(t('scenario.degraded.badge', { count: this.#warnings.length })),
            )
          : null,
        el(
          'span',
          'text-sm text-subtle',
          text(t('scenario.stepCount', { count: scenario.steps.length })),
        ),
      ),
      el(
        'div',
        'flex flex-wrap items-center gap-2',
        this.#importButton(scenario),
        this.#runButton(scenario),
        this.#stepButton(scenario),
        this.#exportMenu(scenario),
        duplicate,
        remove,
      ),
      this.#proxyRow(scenario),
    )
  }

  #degradedNotice() {
    if (!this.#warnings.length) return null
    const box = el(
      'div',
      'alert alert-warning alert-soft flex-col items-start gap-1 text-sm',
      el('span', 'font-bold', text(t('scenario.degraded.title', { count: this.#warnings.length }))),
      el(
        'ul',
        'list-disc ps-4 flex flex-col gap-0.5',
        ...this.#warnings.map((warning) =>
          el('li', '', text(t(`scenario.issue.${warning.code}`, warning))),
        ),
      ),
    )
    box.setAttribute('role', 'note')
    box.dataset.scenarioDegraded = ''
    return box
  }

  #importButton(scenario) {
    if (!this.#actions?.importFile || scenario.steps.length) return null
    const btn = el(
      'button',
      'btn btn-sm btn-outline gap-1.5',
      icon('import'),
      text(t('scenario.importFile')),
    )
    btn.type = 'button'
    btn.dataset.scenarioImportButton = ''
    btn.addEventListener('click', () => this.#actions.importFile())
    return btn
  }

  #exportMenu(scenario) {
    const item = (label, onClick, marker = 'scenarioExport') => {
      const btn = el('button', 'text-left', text(label))
      btn.type = 'button'
      btn.dataset[marker] = label
      btn.addEventListener('click', () => {
        menu.close()
        onClick()
      })
      return el('li', '', btn)
    }
    const base = slugify(scenario.name) || 'scenario'
    const summary = el(
      'summary',
      'btn btn-sm btn-outline gap-1.5 font-normal',
      icon('export'),
      text(t('scenario.export')),
    )
    const list = el(
      'ul',
      'dropdown-content menu menu-sm bg-base-100 rounded-box border border-base-300 shadow-sm z-10 w-64 p-1',
    )
    // `main` clips its overflow: with no step this is the first button of the row, and a
    // `dropdown-end` menu would be cut off.
    const menu = detailsDropdown('dropdown-start', summary, list)
    list.append(
      item(t('scenario.export.file'), () =>
        downloadText(`${base}.json`, JSON.stringify(encodeScenarioFile(scenario), null, 2)),
      ),
      item(t('scenario.export.link'), () => this.#copyShareLink(scenario)),
      item(t('scenario.export.arazzo'), () =>
        downloadText(
          `${base}.arazzo.json`,
          JSON.stringify(
            this.#publishedRecipe(scenario) ??
              toArazzo(scenario, { ops: [...this.#ops.values()], sourceUrl: this.#schemaUrl }),
            null,
            2,
          ),
        ),
      ),
    )
    if (this.#actions?.importFile) {
      list.append(
        el('li', 'pointer-events-none', el('div', 'divider my-0')),
        item(t('scenario.importFile'), () => this.#actions.importFile(), 'scenarioImport'),
      )
    }
    menu.details.dataset.scenarioExportMenu = ''
    return menu.details
  }

  async #copyShareLink(scenario) {
    const url = new URL(window.location.href)
    url.hash = scenarioImportHash(encodeScenarioLink(scenario))
    if (!(await writeClipboard(url.href))) {
      this.#actions?.notify?.('error', t('scenario.export.linkError'))
      return
    }
    if (url.href.length > SHARE_URL_MAX) {
      this.#actions?.notify?.('error', t('scenario.export.linkTooLong'))
      return
    }
    this.#actions?.notify?.('success', t('scenario.export.linkCopied'))
  }

  #runButton(scenario) {
    if (!this.#actions?.run || !scenario.steps.length) return null
    const btn = el(
      'button',
      'btn btn-sm btn-primary gap-1.5',
      this.#running ? el('span', 'loading loading-spinner loading-xs') : icon('run'),
      text(this.#running ? t('scenario.running') : t('scenario.runAll')),
    )
    btn.type = 'button'
    // Not disabled while running: a disabled button loses the focus. The guard below blocks a
    // second run.
    btn.dataset.keepFocus = 'scenario-run'
    btn.addEventListener('click', () => {
      if (!this.#running) this.#run(scenario)
    })
    return btn
  }

  #stepButton(scenario) {
    if (!this.#actions?.runStepByStep || !scenario.steps.length) return null
    const btn = el(
      'button',
      'btn btn-sm btn-outline btn-primary gap-1.5',
      icon('step'),
      text(t('scenario.runStepByStep')),
    )
    btn.type = 'button'
    btn.disabled = this.#running
    btn.addEventListener('click', () => {
      this.beginRun()
      this.#actions.runStepByStep(scenario)
    })
    return btn
  }

  beginRun() {
    this.#report.clear()
    this.#summary = null
    this.#running = true
    this.#activeStepId = null
    announce(t('scenario.running'))
    this.#refresh()
  }

  pushStepResult(result) {
    this.#report.set(result.stepId, result)
    this.#activeStepId = result.stepId
    if (result.result?.response) this.#responses.set(result.stepId, result.result.response)
    this.#refresh()
  }

  endRun() {
    this.#running = false
    this.#summary = summarize([...this.#report.values()])
    announce(
      t('scenario.summary', {
        ok: this.#summary.counts.ok,
        total: this.#summary.total,
        ms: this.#summary.durationMs,
      }),
    )
    this.#refresh()
  }

  #proxyRow(scenario) {
    if (!this.#actions?.proxyAvailable || !scenario.steps.length) return null
    const toggle = el('input', 'toggle toggle-xs')
    toggle.type = 'checkbox'
    toggle.checked = this.#proxyOn
    toggle.disabled = this.#running
    toggle.addEventListener('change', () => {
      this.#proxyOn = toggle.checked
    })
    const label = el(
      'label',
      'label text-xs gap-2 cursor-pointer text-subtle',
      toggle,
      text(t('tryit.proxy')),
    )
    label.title = t('scenario.proxyHint')
    return el('div', 'flex justify-end', label)
  }

  #prerequisites(scenario) {
    const { required } = scenarioVariables(scenario)
    if (!required.length) return null
    const env = this.#actions?.env?.() ?? null
    const variables = env?.variables ?? {}
    const missing = required.filter((name) => !variables[name]?.value)
    const chips = required.map((name) => {
      const provided = !!variables[name]?.value
      return el(
        'span',
        `badge badge-sm font-mono ${provided ? 'badge-success badge-outline' : 'badge-error'}`,
        text(`{{${name}}}`),
      )
    })
    const box = el(
      'div',
      'rounded-box border border-base-300 p-3 flex flex-col gap-2',
      el(
        'div',
        'flex flex-wrap items-center gap-2',
        el('span', 'text-label uppercase text-subtle', text(t('scenario.prerequisites'))),
        env?.name ? el('span', 'badge badge-ghost badge-sm', text(env.name)) : null,
      ),
      el('div', 'flex flex-wrap gap-1.5', ...chips),
    )
    if (missing.length) {
      const hint = el(
        'span',
        'text-sm',
        text(t('scenario.varMissing', { names: missing.join(', ') })),
      )
      const manage = this.#actions?.manageEnv
        ? (() => {
            const btn = el('button', 'btn btn-xs btn-outline', text(t('env.manage')))
            btn.type = 'button'
            btn.addEventListener('click', () => this.#actions.manageEnv())
            return btn
          })()
        : null
      box.append(el('div', 'flex flex-wrap items-center gap-2', hint, manage))
    }
    return box
  }

  #publishedRecipe(scenario) {
    if (this.#recipe.scenario !== scenario || this.#recipe.source !== this.#source) {
      this.#recipe = {
        scenario,
        source: this.#source,
        document: publishedArazzo(
          { arazzo: this.#source?.arazzo ?? null, scenario },
          { ops: [...this.#ops.values()], specUrl: this.#schemaUrl },
        ),
      }
    }
    return this.#recipe.document
  }

  #ciPanel(scenario, preview) {
    if (preview || !this.#ci) return null
    const declared = this.#source?.arazzo ?? null
    return ciPanel({
      document: this.#publishedRecipe(scenario),
      name: scenario.name,
      scenarioId: scenario.id,
      url: declared && this.#source?.url ? new URL(this.#source.url, location.href).href : '',
      authored: !!declared,
      state: this.#ciState,
      onState: (patch) => Object.assign(this.#ciState, patch),
    })
  }

  #stepRow(step, index, scenario, local) {
    const op = this.#ops.get(step.opId)
    const result = this.#report.get(step.id) ?? null
    const marker = el('span', 'api-step-marker', text(String(index + 1)))
    marker.dataset.stepMarker = ''
    const head = el(
      'div',
      'flex flex-wrap items-center gap-2',
      el('span', methodBadgeClass(op?.method, 'badge-sm'), text(op?.method ?? '?')),
    )
    if (op) {
      const link = el('a', 'link link-hover font-mono text-sm break-all', text(op.path))
      link.href = opHash(op.id)
      head.append(
        link,
        op.summary ? el('span', 'text-sm text-subtle truncate', text(op.summary)) : null,
      )
    } else {
      head.append(
        el('code', 'font-mono text-sm break-all text-subtle', text(step.opId)),
        el('span', 'badge badge-error badge-sm', text(t('scenario.opMissing'))),
      )
    }
    head.append(el('span', 'grow'), ...this.#stepActions(step, index, scenario, local))

    const dimmed = result?.status === 'skipped' ? ' text-faint' : ''
    const row = el(
      'li',
      `relative border border-base-300 rounded-box p-3 flex flex-col gap-2${dimmed}`,
      marker,
      head,
    )
    row.dataset.stepId = step.id
    if (result) row.dataset.stepStatus = result.status
    if (step.id === this.#activeStepId) row.dataset.stepActive = ''
    const anchor = requestAnchor(op, step)
    if (anchor) row.append(anchor)
    const note = markdownBlock(step.note)
    if (note) row.append(el('div', 'text-sm', note))
    const chips = [
      ...this.#usesChips(step, index, scenario, local),
      ...step.extract.map((extract) =>
        el(
          'span',
          'badge badge-ghost badge-sm font-mono',
          text(`{{${extract.name}}} ← ${sourceLabel(extract)}`),
        ),
      ),
      ...expectChips(step.expect),
      ...(needsInteractive(step.request)
        ? [el('span', 'badge badge-warning badge-sm', text(t('scenario.needsInteractive')))]
        : []),
    ]
    if (chips.length) row.append(el('div', 'flex flex-wrap gap-1.5', ...chips))
    if (local) row.append(this.#chainEditor(step, index))
    if (result) row.append(stepReportBlock(result, { openHistory: this.#historyOpener(scenario) }))
    return row
  }

  #historyOpener(scenario) {
    const open = this.#actions?.openHistory
    if (!open) return null
    return ({ stepId }) => open({ scenarioId: scenario.id, stepId })
  }

  #usesChips(step, index, scenario, local) {
    const names = [...stepReferences(step)]
    if (!names.length) return []
    const producers = new Map()
    scenario.steps.slice(0, index).forEach((previous, i) => {
      for (const extract of previous.extract ?? []) producers.set(extract.name, i + 1)
    })
    const envVariables = this.#actions?.env?.()?.variables ?? {}
    return names.map((name) => {
      const from = producers.get(name)
      const inEnv = !from && !!envVariables[name]?.value
      if (!from && !inEnv) return this.#unknownVarChip(name, index, scenario, local)
      const source = from
        ? t('scenario.uses.fromStep', { index: from })
        : t('scenario.uses.fromEnv')
      const classes = from
        ? 'badge badge-sm font-mono badge-success badge-outline'
        : 'badge badge-sm font-mono badge-ghost'
      const chip = el('span', classes, text(`{{${name}}} ⇠ ${source}`))
      chip.dataset.usesVariable = name
      return chip
    })
  }

  #unknownVarChip(name, index, scenario, local) {
    const label = `{{${name}}} ⇠ ${t('scenario.uses.unknown')}`
    const classes = 'badge badge-sm font-mono badge-error badge-outline'
    const suggestions = local
      ? suggestSources(name, {
          steps: scenario.steps.slice(0, index),
          opFor: (step) => this.#ops.get(step.opId) ?? null,
          responseFor: (step) => this.#responses.get(step.id) ?? null,
        })
      : []
    if (!suggestions.length) {
      const chip = el('span', classes, text(label))
      chip.dataset.usesVariable = name
      return chip
    }
    const summary = el('summary', `${classes} cursor-pointer list-none`, text(label))
    summary.dataset.usesVariable = name
    summary.title = t('scenario.uses.suggestTitle', { name })
    const list = el(
      'ul',
      'dropdown-content menu menu-sm bg-base-100 rounded-box border border-base-300 shadow-sm z-10 w-80 p-1',
    )
    const dropdown = detailsDropdown('dropdown-start', summary, list)
    list.append(
      el('li', 'menu-title px-2 py-1 text-xs', text(t('scenario.uses.suggestTitle', { name }))),
      ...suggestions.map((suggestion) => {
        const btn = el(
          'button',
          'flex items-center gap-2 text-left',
          el('span', 'badge badge-ghost badge-xs shrink-0', text(String(suggestion.stepIndex + 1))),
          el('span', 'font-mono text-xs truncate', text(pathLabel(suggestion.pointer))),
          el('span', 'grow'),
          suggestion.preview
            ? el('span', 'font-mono text-xs text-faint shrink-0', text(suggestion.preview))
            : null,
          el(
            'span',
            'text-xs text-faint shrink-0',
            text(suggestion.observed ? t('scenario.uses.observed') : t('scenario.uses.declared')),
          ),
        )
        btn.type = 'button'
        btn.dataset.suggestPointer = suggestion.pointer
        btn.addEventListener('click', () => {
          dropdown.close()
          this.#applySuggestion(name, suggestion)
        })
        return el('li', 'max-w-full', btn)
      }),
    )
    return dropdown.details
  }

  #applySuggestion(name, { stepIndex, pointer, source }) {
    this.#commit((next) => {
      const target = { ...next.steps[stepIndex] }
      const extract = [...(target.extract ?? [])]
      const row = { name, source, pointer, persist: false, sensitive: false }
      const existing = extract.findIndex((line) => line.name === name)
      if (existing >= 0) extract[existing] = { ...extract[existing], ...row }
      else extract.push(row)
      target.extract = extract
      next.steps[stepIndex] = target
    })
    this.#actions?.notify?.('success', t('scenario.uses.chained', { name, index: stepIndex + 1 }))
  }

  #chainEditor(step, index) {
    const editor = stepChainEditor(step, {
      response: this.#responses.get(step.id) ?? null,
      op: this.#ops.get(step.opId) ?? null,
      open: this.#openEditors.has(step.id),
      ui: this.#editorState(step.id),
      update: (mutate) =>
        this.#commit((next) => {
          const copy = { ...next.steps[index] }
          mutate(copy)
          next.steps[index] = copy
        }),
    })
    editor.addEventListener('toggle', () => {
      if (editor.open) this.#openEditors.add(step.id)
      else this.#openEditors.delete(step.id)
    })
    return editor
  }

  // The editor keeps a reference to this object: mutate it, never hand out a copy.
  #editorState(stepId) {
    const state = this.#editorUi.get(stepId) ?? {}
    this.#editorUi.set(stepId, state)
    return { state, patch: (values) => Object.assign(state, values) }
  }

  #summaryBar() {
    if (!this.#summary) return null
    const { counts, total, durationMs, persist } = this.#summary
    const bar = el(
      'div',
      `alert ${this.#summary.ok ? 'alert-success' : 'alert-error'} flex flex-wrap items-center gap-3`,
      el('span', '', text(t('scenario.summary', { ok: counts.ok, total, ms: durationMs }))),
    )
    bar.setAttribute('role', 'status')
    if (persist.length && this.#actions?.persist) {
      const btn = el('button', 'btn btn-sm', text(t('scenario.persist', { count: persist.length })))
      btn.type = 'button'
      btn.addEventListener('click', async () => {
        btn.disabled = true
        await this.#actions.persist(persist)
        this.#summary = { ...this.#summary, persist: [] }
        this.#refresh()
      })
      bar.append(btn)
    }
    return bar
  }

  #stepActions(step, index, scenario, local) {
    if (!local) return []
    const move = (delta) => {
      const btn = el('button', 'btn btn-ghost btn-xs btn-square', text(delta < 0 ? '↑' : '↓'))
      btn.type = 'button'
      btn.disabled = delta < 0 ? index === 0 : index === scenario.steps.length - 1
      btn.setAttribute('aria-label', t(delta < 0 ? 'scenario.moveUp' : 'scenario.moveDown'))
      btn.addEventListener('click', () =>
        this.#commit((next) => {
          const [moved] = next.steps.splice(index, 1)
          next.steps.splice(index + delta, 0, moved)
        }),
      )
      return btn
    }
    const item = (label, onClick, classes = '') => {
      const btn = el('button', classes, text(label))
      btn.type = 'button'
      btn.addEventListener('click', () => {
        menu.close()
        onClick()
      })
      return el('li', '', btn)
    }
    const summary = el('summary', 'btn btn-ghost btn-xs btn-square')
    summary.innerHTML = DOTS_SVG
    summary.setAttribute('aria-label', t('scenario.stepMenu'))
    const list = el(
      'ul',
      'dropdown-content menu menu-sm bg-base-100 rounded-box border border-base-300 shadow-sm z-10 w-64 p-1',
    )
    const menu = detailsDropdown('dropdown-end', summary, list)
    list.append(
      item(
        t('scenario.deleteStep'),
        () => this.#commit((next) => next.steps.splice(index, 1)),
        'text-error',
      ),
    )
    return [
      this.#openStepButton(step, scenario),
      this.#updateStepButton(step, index),
      move(-1),
      move(1),
      menu.details,
    ]
  }

  #openStepButton(step, scenario) {
    const btn = el('button', 'btn btn-xs btn-primary', text(t('scenario.openInTryIt')))
    btn.type = 'button'
    btn.dataset.stepAction = 'open'
    btn.addEventListener('click', () => this.#actions?.openStep(step, scenario))
    return btn
  }

  #updateStepButton(step, index) {
    return iconAction('update', t('scenario.updateFromTryIt'), () => this.#recapture(step, index))
  }

  #recapture(step, index) {
    const request = this.#actions?.recaptureStep(step)
    if (!request) {
      this.#actions?.notify?.('error', t('scenario.recaptureNeedsPanel'))
      return
    }
    this.#commit((next) => {
      next.steps[index] = { ...next.steps[index], request }
    })
    this.#actions?.notify?.('success', t('scenario.stepUpdated'))
  }

  async #run(scenario) {
    this.beginRun()
    try {
      await this.#actions.run(scenario, {
        proxy: this.#proxyOn,
        onStep: (result) => this.pushStepResult(result),
      })
    } catch (err) {
      console.error('[api-doc] scenario run failed:', err)
      this.#actions?.notify?.('error', t('scenario.runError'))
    }
    this.endRun()
  }
}

// Headers are left out on purpose: a captured one can hold a credential.
function requestAnchor(op, step) {
  if (!op) return null
  const request = step.request ?? {}
  const asText = (value) =>
    Array.isArray(value)
      ? value.join(',')
      : value && typeof value === 'object'
        ? JSON.stringify(value)
        : String(value)
  const path = op.path.replace(/\{([^{}]+)\}/g, (match, name) => {
    const value = request.path?.[name]
    return value === undefined || value === '' ? match : asText(value)
  })
  const query = Object.entries(request.query ?? {})
    .filter(([, value]) => value !== undefined && value !== '')
    .map(([name, value]) => `${name}=${asText(value)}`)
  if (request.queryString) query.push(request.queryString)
  const line = `${(op.method ?? '').toUpperCase()} ${path}${query.length ? `?${query.join('&')}` : ''}`
  const anchor = el('div', 'api-code-panel px-3 py-2 text-xs break-all', text(line))
  anchor.dataset.stepRequest = ''
  return anchor
}

function pathLabel(pointer) {
  return pointerToPath(pointer) || t('scenario.chain.wholeBody')
}

function sourceLabel(extract) {
  return extract.source === 'header' ? extract.pointer : pathLabel(extract.pointer)
}

function iconAction(name, label, onClick) {
  const btn = el('button', 'btn btn-ghost btn-xs btn-square', icon(name))
  btn.type = 'button'
  btn.title = label
  btn.setAttribute('aria-label', label)
  btn.dataset.stepAction = name
  btn.addEventListener('click', onClick)
  return btn
}

function expectChips(expect) {
  if (!expect) return []
  const chips = []
  if (expect.status !== undefined) {
    chips.push(el('span', 'badge badge-outline badge-sm font-mono', text(String(expect.status))))
  }
  for (const assertion of activeAssertions(expect)) {
    if (assertion.op === 'matches') {
      chips.push(el('span', 'badge badge-outline badge-sm font-mono', text(`${assertion.query} ?`)))
      continue
    }
    const path = pathLabel(assertion.pointer)
    const label =
      assertion.op === 'equals'
        ? `${path} = ${assertion.value}`
        : assertion.op === 'regex'
          ? `${path} ~ /${assertion.value}/`
          : `${path} ?`
    chips.push(el('span', 'badge badge-outline badge-sm font-mono', text(label)))
  }
  return chips
}

if (!customElements.get('api-scenario-view'))
  customElements.define('api-scenario-view', ApiScenarioView)
