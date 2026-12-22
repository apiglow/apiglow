import { t } from '../i18n/index.js'
import {
  decodeSetupLink,
  encodeSetupLink,
  setupFormIssues,
  setupFormPayload,
  setupSharesSecret,
} from '../env/setup-link.js'
import { modalDismiss, openModal } from './a11y.js'
import { checkbox, el, labeled, text, textInput } from './dom.js'
import { envColorPicker } from './env-color-picker.js'
import { envValueBox, removeRowButton } from './env-fields.js'
import { setupLinkOutput } from './setup-link-output.js'

const ISSUE_KEYS = {
  name: 'envSetup.builder.errName',
  nameChars: 'envSetup.builder.errNameLength',
  valueChars: 'envSetup.builder.errValueLength',
  variables: 'envSetup.builder.errTooManyVariables',
  headers: 'envSetup.builder.errTooManyHeaders',
  duplicate: 'envSetup.builder.errDuplicate',
}

class EnvSetupBuilder extends HTMLElement {
  #dialog = null
  #body = null
  #specId = null
  #state = null
  #output = null
  #errors = null
  #previewBtn = null
  #encoded = null

  onPreview = null

  set specId(id) {
    this.#specId = id || null
  }

  open() {
    this.#state = { name: '', baseUrl: '', color: null, variables: [], headers: [] }
    this.#render()
    openModal(this.#dialog)
  }

  connectedCallback() {
    const { backdrop, dismiss } = modalDismiss({
      backdropLabel: t('envSetup.close'),
      closeLabel: t('envSetup.close'),
    })
    this.#body = el('div', 'flex flex-col gap-3')
    this.#dialog = el(
      'dialog',
      'modal',
      el('div', 'modal-box max-w-2xl', dismiss, this.#body),
      backdrop,
    )
    this.replaceChildren(this.#dialog)
  }

  #render() {
    const state = this.#state
    const title = el('h3', 'text-lg font-bold', text(t('envSetup.builder.title')))
    title.id = 'apidoc-env-setup-builder-title'
    this.#dialog.setAttribute('aria-labelledby', title.id)

    const nameInput = this.#field(state, 'name', 'input input-sm')
    nameInput.dataset.setupField = 'envName'
    const baseUrlInput = this.#field(state, 'baseUrl', 'input input-sm font-mono w-full')
    baseUrlInput.dataset.setupField = 'baseUrl'
    baseUrlInput.placeholder = 'https://api.example.com/v1'

    const colorRow = envColorPicker(state.color, (color) => {
      state.color = color
      this.#render()
    })

    this.#errors = el('ul', 'alert alert-error alert-soft text-xs py-2 flex-col items-start gap-1')
    this.#errors.setAttribute('role', 'alert')
    this.#errors.dataset.setupBuilderErrors = ''
    this.#output = setupLinkOutput()

    this.#previewBtn = el('button', 'btn btn-sm btn-primary', text(t('envSetup.builder.preview')))
    this.#previewBtn.type = 'button'
    this.#previewBtn.dataset.setupPreview = ''
    this.#previewBtn.addEventListener('click', () => {
      this.#dialog.close()
      this.onPreview?.(this.#encoded)
    })
    const close = el('form', '', el('button', 'btn btn-sm', text(t('envSetup.close'))))
    close.method = 'dialog'

    this.#body.replaceChildren(
      el(
        'div',
        'flex flex-col gap-1 pe-8',
        title,
        el('p', 'text-xs text-subtle', text(t('envSetup.builder.intro'))),
      ),
      el(
        'div',
        'grid grid-cols-1 sm:grid-cols-[12rem_1fr] gap-2',
        labeled(t('env.name'), nameInput),
        labeled(t('env.baseUrl'), baseUrlInput),
      ),
      colorRow,
      this.#rowsFieldset({
        kind: 'variable',
        rows: state.variables,
        legend: t('env.variables'),
        addLabel: t('env.addVariable'),
        blankRow: () => ({ name: '', value: '', sensitive: false, carry: true }),
        renderRow: (row) => this.#variableRow(state.variables, row),
        hint: t('envSetup.share.skeletonHint'),
      }),
      this.#rowsFieldset({
        kind: 'header',
        rows: state.headers,
        legend: t('env.headers'),
        addLabel: t('env.addHeader'),
        blankRow: () => ({ name: '', value: '' }),
        renderRow: (row) => this.#headerRow(state.headers, row),
      }),
      this.#errors,
      this.#output.node,
      el('p', 'text-xs text-subtle', text(t('envSetup.builder.previewHint'))),
      el('div', 'modal-action', close, this.#previewBtn),
    )
    this.#refresh()
  }

  #rowsFieldset({ kind, rows, legend, addLabel, blankRow, renderRow, hint = null }) {
    const add = el('button', 'btn btn-xs btn-soft btn-primary self-start', text(`+ ${addLabel}`))
    add.type = 'button'
    add.dataset.setupAddRow = kind
    add.addEventListener('click', () => {
      rows.push(blankRow())
      this.#render()
    })
    return el(
      'fieldset',
      'fieldset',
      el('legend', 'fieldset-legend', text(legend)),
      el('div', 'flex flex-col gap-1', ...rows.map(renderRow)),
      add,
      hint ? el('p', 'text-xs text-subtle', text(hint)) : null,
    )
  }

  #variableRow(rows, row) {
    const nameInput = this.#field(row, 'name', 'input input-sm font-mono w-full sm:w-44')
    nameInput.placeholder = t('env.varName')
    nameInput.setAttribute('aria-label', t('env.varName'))
    nameInput.dataset.setupField = 'name'

    const valueInput = this.#field(row, 'value', 'grow font-mono')
    valueInput.placeholder = t('env.varValue')
    valueInput.setAttribute('aria-label', t('env.varValue'))
    valueInput.dataset.setupField = 'value'

    const sensitive = checkbox(row.sensitive, (on) => {
      row.sensitive = on
      row.carry = !on
      this.#render()
    })
    sensitive.dataset.setupSensitive = ''

    const carry = checkbox(row.carry, (on) => {
      row.carry = on
      this.#refresh()
    })
    carry.dataset.setupCarry = ''

    const container = el(
      'div',
      'flex flex-wrap items-center gap-2',
      nameInput,
      envValueBox(valueInput, { sensitive: row.sensitive }),
      el('label', 'label text-xs gap-1 cursor-pointer', sensitive, text(t('env.sensitive'))),
      el('label', 'label text-xs gap-1 cursor-pointer', carry, text(t('envSetup.builder.carry'))),
      removeRowButton(() => this.#removeRow(rows, row)),
    )
    container.dataset.setupRow = 'variable'
    return container
  }

  #headerRow(rows, row) {
    const nameInput = this.#field(row, 'name', 'input input-sm font-mono w-full sm:w-44')
    nameInput.placeholder = 'X-Header'
    nameInput.setAttribute('aria-label', t('env.varName'))
    nameInput.dataset.setupField = 'name'
    const valueInput = this.#field(row, 'value', 'input input-sm font-mono grow basis-40')
    valueInput.setAttribute('aria-label', t('env.varValue'))
    valueInput.dataset.setupField = 'value'
    const container = el(
      'div',
      'flex flex-wrap items-center gap-2',
      nameInput,
      valueInput,
      removeRowButton(() => this.#removeRow(rows, row)),
    )
    container.dataset.setupRow = 'header'
    return container
  }

  #removeRow(rows, row) {
    rows.splice(rows.indexOf(row), 1)
    this.#render()
  }

  #refresh() {
    const { env, selection } = setupFormPayload(this.#state)
    const errors = setupFormIssues(env).map(({ code, ...params }) => t(ISSUE_KEYS[code], params))
    let encoded = errors.length ? null : encodeSetupLink(env, selection, { specId: this.#specId })
    if (encoded && !decodeSetupLink(encoded)) {
      errors.push(t('envSetup.builder.errPayload'))
      encoded = null
    }
    this.#encoded = encoded
    this.#errors.replaceChildren(...errors.map((message) => el('li', '', text(message))))
    this.#errors.classList.toggle('hidden', errors.length === 0)
    this.#output.update(encoded, { sharesSecret: setupSharesSecret(env, selection) })
    this.#previewBtn.disabled = !encoded
  }

  #field(target, key, className) {
    return textInput(
      target[key],
      (v) => {
        target[key] = v
        this.#refresh()
      },
      className,
      { event: 'input' },
    )
  }
}

export function setupBuilderCard(onOpen) {
  const btn = el('button', 'btn btn-sm btn-primary btn-soft', text(t('envSetup.builder.action')))
  btn.type = 'button'
  btn.dataset.setupBuilderOpen = ''
  btn.addEventListener('click', onOpen)
  return el(
    'div',
    'card card-border border-base-300 bg-base-200/50',
    el(
      'div',
      'card-body p-4 gap-3',
      el(
        'div',
        'flex flex-wrap items-baseline gap-x-3 gap-y-1',
        el('h2', 'card-title text-base', text(t('envSetup.builder.cardTitle'))),
        el('span', 'text-sm text-subtle', text(t('envSetup.builder.cardIntro'))),
      ),
      el('div', 'card-actions', btn),
    ),
  )
}

if (!customElements.get('env-setup-builder'))
  customElements.define('env-setup-builder', EnvSetupBuilder)
