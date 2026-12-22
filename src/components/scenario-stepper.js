import { MASK } from '../export/redact.js'
import { t } from '../i18n/index.js'
import { el, text } from './dom.js'
import { markdownBlock } from './markdown.js'
import { methodBadgeClass } from './method-colors.js'
import { stepReportBlock } from './scenario-report.js'

class ScenarioStepper extends HTMLElement {
  #state = null
  onDecision = null

  set state(state) {
    this.#state = state
    this.#render()
  }

  connectedCallback() {
    this.classList.add('block')
    this.#render()
  }

  #render() {
    const state = this.#state
    if (!state) {
      this.replaceChildren()
      this.classList.add('hidden')
      return
    }
    this.classList.remove('hidden')
    const { index, total, step, op, result, awaiting } = state
    const progress = el('progress', 'progress progress-primary h-1')
    progress.max = total
    progress.value = awaiting ? index : index + 1

    const quit = el('button', 'btn btn-ghost btn-xs', text(t('scenario.step.quit')))
    quit.type = 'button'
    quit.dataset.stepAction = 'quit'
    quit.addEventListener('click', () => this.onDecision?.('quit'))

    const head = el(
      'div',
      'flex flex-wrap items-center gap-2',
      el(
        'span',
        'badge badge-primary badge-sm',
        text(t('scenario.step.position', { index: index + 1, total })),
      ),
      el(
        'span',
        'text-sm font-bold min-w-0 truncate',
        text(state.scenarioName || t('scenario.untitled')),
      ),
      el('span', 'grow'),
      quit,
    )

    const target = el(
      'div',
      'flex flex-wrap items-center gap-2 text-xs',
      el('span', methodBadgeClass(op?.method), text(op?.method ?? '?')),
      el('code', 'font-mono break-all', text(op?.path ?? step?.opId ?? '')),
    )

    const box = el(
      'div',
      'rounded-box border border-primary/40 bg-base-100 p-3 flex flex-col gap-2 mb-3',
      head,
      progress,
      target,
    )
    box.setAttribute('role', 'region')
    box.setAttribute('aria-label', t('scenario.step.region'))
    const scope = availableVariables(state.variables)
    if (scope) box.append(scope)
    const note = markdownBlock(step?.note)
    if (note) box.append(el('div', 'text-sm', note))

    if (awaiting) {
      box.append(el('p', 'text-sm', text(t('scenario.step.sendHint'))))
    } else if (result) {
      box.append(stepReportBlock(result, { showMissing: false }))
    }
    const form = this.#missingForm(result?.missing ?? [])
    if (form) box.append(form)
    box.append(el('div', 'flex flex-wrap items-center gap-2', ...this.#actions(state)))
    this.replaceChildren(box)
  }

  #missingForm(missing) {
    if (!missing.length) return null
    const inputs = missing.map((name) => {
      const input = el('input', 'input input-xs font-mono grow min-w-24')
      input.type = 'text'
      input.dataset.missingVar = name
      input.setAttribute('aria-label', name)
      return { name, input }
    })
    const persist = el('input', 'checkbox checkbox-xs')
    persist.type = 'checkbox'
    persist.dataset.missingPersist = ''
    const submit = el(
      'button',
      'btn btn-xs btn-primary self-start',
      text(t('scenario.step.provideApply')),
    )
    submit.type = 'submit'
    submit.dataset.stepAction = 'provide'
    const form = el(
      'form',
      'rounded-box border border-warning/40 bg-warning/5 p-2 flex flex-col gap-1.5',
      el('span', 'text-label uppercase text-subtle', text(t('scenario.step.provideTitle'))),
      ...inputs.map(({ name, input }) =>
        el(
          'label',
          'flex items-center gap-2',
          el('code', 'font-mono text-xs shrink-0', text(`{{${name}}}`)),
          input,
        ),
      ),
      el(
        'label',
        'label text-xs gap-1 cursor-pointer self-start',
        persist,
        text(t('scenario.step.providePersist')),
      ),
      submit,
    )
    form.addEventListener('submit', (event) => {
      event.preventDefault()
      const variables = {}
      for (const { name, input } of inputs) {
        if (input.value !== '') variables[name] = { value: input.value, sensitive: false }
      }
      if (!Object.keys(variables).length) return
      this.onDecision?.('provide', { variables, persist: persist.checked })
    })
    return form
  }

  #actions(state) {
    const { index, total, result, awaiting } = state
    const button = (label, kind, classes) => {
      const btn = el('button', classes, text(label))
      btn.type = 'button'
      btn.dataset.stepAction = kind
      btn.addEventListener('click', () => this.onDecision?.(kind))
      return btn
    }
    const last = index >= total - 1
    if (awaiting) {
      return [
        index > 0 ? button(t('scenario.step.previous'), 'prev', 'btn btn-xs btn-outline') : null,
        button(t('scenario.step.skip'), 'skip', 'btn btn-xs btn-outline'),
        button(t('scenario.step.reload'), 'resume', 'btn btn-xs btn-ghost'),
      ].filter(Boolean)
    }
    if (result?.status === 'ok') {
      return [
        button(
          last ? t('scenario.step.finish') : t('scenario.step.next'),
          'next',
          'btn btn-sm btn-primary',
        ),
        index > 0 ? button(t('scenario.step.previous'), 'prev', 'btn btn-xs btn-outline') : null,
      ].filter(Boolean)
    }
    return [
      button(t('scenario.step.retry'), 'retry', 'btn btn-sm btn-primary'),
      last ? null : button(t('scenario.step.continue'), 'continue', 'btn btn-xs btn-outline'),
      button(t('scenario.step.stop'), 'stop', 'btn btn-xs btn-error btn-outline'),
    ].filter(Boolean)
  }
}

function availableVariables(variables) {
  const entries = Object.entries(variables ?? {})
  if (!entries.length) return null
  return el(
    'div',
    'flex flex-wrap items-center gap-1.5',
    el('span', 'text-label uppercase text-subtle', text(t('scenario.step.variables'))),
    ...entries.map(([name, entry]) => {
      const chip = el(
        'span',
        'badge badge-ghost badge-sm font-mono',
        text(`{{${name}}} = ${entry?.sensitive ? MASK : (entry?.value ?? '')}`),
      )
      chip.dataset.runVariable = name
      return chip
    }),
  )
}

if (!customElements.get('scenario-stepper'))
  customElements.define('scenario-stepper', ScenarioStepper)
