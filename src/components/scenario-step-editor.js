import { t } from '../i18n/index.js'
import { parseJsonBody } from '../scenarios/evaluate.js'
import {
  chainableResponses,
  preferredResponse,
  responseLeaves,
  schemaLeaves,
  variableNameFor,
} from '../scenarios/inspect.js'
import { normalizeExpect } from '../scenarios/model.js'
import { pathToPointer, pointerToPath, resolvePointer } from '../scenarios/pointer.js'
import { linkTabPanel, wireTablist } from './a11y.js'
import { el, text } from './dom.js'
import { statusColorClass } from './method-colors.js'

const INDENT_PX = 12

export function stepChainEditor(
  step,
  { response = null, op = null, update, open = false, ui = null },
) {
  const body = el('div', 'flex flex-col gap-3 pt-2')
  const summary = el(
    'summary',
    'cursor-pointer text-xs font-bold uppercase text-subtle select-none',
    text(t('scenario.chain.title')),
  )
  const details = el('details', 'border-t border-base-200 pt-2', summary, body)
  details.dataset.stepEditor = ''

  const addExtract = (pointer, { source = 'body' } = {}) =>
    update((next) => {
      next.extract = [
        ...next.extract,
        {
          name: uniqueName(next.extract, variableNameFor(pointer)),
          source,
          pointer,
          persist: false,
          sensitive: false,
        },
      ]
    })

  // `null` is an observed value: the comparator reads it as `String(null)`, so an empty string
  // would never match.
  const addAssertion = (pointer, value) =>
    update((next) => {
      const expect = next.expect ?? { status: undefined, assertions: [] }
      const assertion =
        value === undefined
          ? { pointer, op: 'exists' }
          : { pointer, op: 'equals', value: String(value) }
      next.expect = { ...expect, assertions: [...(expect.assertions ?? []), assertion] }
    })

  const fill = () => {
    if (body.childElementCount) return
    body.append(
      sourcesBlock(step, { response, op, ui, addExtract, addAssertion }),
      extractBlock(step, { update, addExtract }),
      expectBlock(step, { update }),
    )
  }
  details.addEventListener('toggle', () => details.open && fill())
  if (open) {
    details.open = true
    fill()
  }
  return details
}

function sourcesBlock(step, { response, op, ui, addExtract, addAssertion }) {
  const box = el('div', 'flex flex-col gap-1')
  box.dataset.chainSources = ''
  const declared = chainableResponses(op)
  const panes = []
  if (response)
    panes.push({
      key: 'response',
      pane: responsePane(response, {
        addExtract,
        addAssertion,
        place: `chain:${step.id}:response`,
      }),
    })
  if (declared.length)
    panes.push({
      key: 'schema',
      pane: schemaPane(step, declared, {
        ui,
        addExtract,
        addAssertion,
        place: `chain:${step.id}:schema`,
      }),
    })
  if (!panes.length) {
    box.append(el('p', 'text-xs text-subtle', text(t('scenario.chain.noResponse'))))
    return box
  }
  if (panes.length > 1) {
    const wanted = panes.findIndex((entry) => entry.key === ui?.state?.tab)
    const tabs = el('div', 'tabs tabs-box tabs-xs self-start')
    tabs.setAttribute('role', 'tablist')
    const select = (index) => {
      panes.forEach((entry, i) => {
        entry.pane.classList.toggle('hidden', i !== index)
        entry.tab.classList.toggle('tab-active', i === index)
      })
      activate(index)
      ui?.patch({ tab: panes[index].key })
    }
    for (const entry of panes) {
      entry.tab = el('button', 'tab', text(t(`scenario.chain.tab.${entry.key}`)))
      entry.tab.type = 'button'
      entry.tab.dataset.chainTab = entry.key
      tabs.append(entry.tab)
      linkTabPanel([entry.tab], entry.pane)
    }
    const activate = wireTablist(
      tabs,
      panes.map((entry) => entry.tab),
      select,
    )
    box.append(tabs)
    for (const entry of panes) box.append(entry.pane)
    select(wanted < 0 ? 0 : wanted)
    return box
  }
  for (const entry of panes) box.append(entry.pane)
  return box
}

function responsePane(response, { addExtract, addAssertion, place }) {
  const parsed = parseJsonBody(response)
  const box = el(
    'div',
    'flex flex-col gap-1',
    el(
      'div',
      'flex flex-wrap items-center gap-2 text-xs',
      el('span', 'font-bold uppercase text-subtle', text(t('scenario.chain.responseTitle'))),
      response.status
        ? el(
            'span',
            `font-mono font-bold ${statusColorClass(response.status)}`,
            text(String(response.status)),
          )
        : null,
      el(
        'span',
        'text-subtle',
        text(parsed.ok ? t('scenario.chain.responseHint') : t('scenario.chain.notJson')),
      ),
    ),
  )
  box.dataset.chainPane = 'response'
  if (!parsed.ok) return box
  const { rows, truncated } = responseLeaves(parsed.value)
  if (!rows.length) {
    box.append(el('p', 'text-xs text-subtle', text(t('scenario.chain.emptyBody'))))
    return box
  }
  box.append(
    leafList(rows, {
      onExtract: (row) => addExtract(row.pointer),
      onAssert: (row) => addAssertion(row.pointer, resolvePointer(parsed.value, row.pointer).value),
      assertTitle: (key) => t('scenario.chain.assertHere', { key }),
      place,
    }),
  )
  if (truncated) box.append(el('p', 'text-xs text-subtle', text(t('scenario.chain.truncated'))))
  return box
}

function schemaPane(step, responses, { ui, addExtract, addAssertion, place }) {
  const box = el('div', 'flex flex-col gap-1')
  box.dataset.chainPane = 'schema'
  const body = el('div', 'flex flex-col gap-1')

  const pick = () => {
    const wanted = ui?.state?.schemaStatus
    return (
      responses.find((r) => r.status === wanted) ??
      preferredResponse(responses, step.expect?.status)
    )
  }

  const header = el(
    'div',
    'flex flex-wrap items-center gap-2 text-xs',
    el('span', 'font-bold uppercase text-subtle', text(t('scenario.chain.schemaTitle'))),
  )
  if (responses.length > 1) {
    const select = el('select', 'select select-xs w-auto font-mono')
    for (const response of responses) {
      const option = el('option', '', text(response.status))
      option.value = response.status
      option.selected = response.status === pick()?.status
      select.append(option)
    }
    select.setAttribute('aria-label', t('scenario.chain.schemaStatus'))
    select.dataset.chainSchemaStatus = ''
    select.addEventListener('change', () => {
      ui?.patch({ schemaStatus: select.value })
      render()
    })
    header.append(select)
  } else {
    header.append(el('span', 'font-mono text-subtle', text(responses[0].status)))
  }
  header.append(el('span', 'text-subtle', text(t('scenario.chain.schemaHint'))))
  box.append(header, body)

  const render = () => {
    const response = pick()
    const parts = []
    if (response?.headers.length) {
      parts.push(
        el('span', 'text-xs font-bold uppercase text-subtle', text(t('scenario.chain.headers'))),
        leafList(
          response.headers.map((header) => ({
            pointer: header.name,
            label: header.name,
            depth: 0,
            container: false,
            preview: header.preview,
            required: header.required,
          })),
          {
            onExtract: (row) => addExtract(row.pointer, { source: 'header' }),
            onAssert: null,
            place: `${place}:headers`,
          },
        ),
      )
    }
    const schema = response?.contents[0]?.schema ?? null
    const { rows, truncated } = schemaLeaves(schema)
    if (rows.length) {
      parts.push(
        leafList(rows, {
          onExtract: (row) => addExtract(row.pointer),
          onAssert: (row) => addAssertion(row.pointer),
          assertTitle: (key) => t('scenario.chain.assertExists', { key }),
          place,
        }),
      )
      if (truncated) parts.push(el('p', 'text-xs text-subtle', text(t('scenario.chain.truncated'))))
    } else if (!response?.headers.length) {
      parts.push(el('p', 'text-xs text-subtle', text(t('scenario.chain.emptyBody'))))
    }
    body.replaceChildren(...parts)
  }
  render()
  return box
}

function leafList(rows, { onExtract, onAssert, assertTitle = () => '', place }) {
  const list = el('div', 'rounded-box bg-base-200/50 p-1 max-h-72 overflow-auto flex flex-col')
  list.dataset.keepScroll = place
  for (const row of rows) {
    const extractTitle = t('scenario.chain.extractHere', { key: row.label })
    let key
    if (row.dynamic) {
      key = el('span', 'font-mono text-xs text-faint', text(row.label))
    } else {
      key = el(
        'button',
        'link link-primary link-hover font-mono text-xs shrink-0 text-start',
        text(row.label),
      )
      key.type = 'button'
      key.title = extractTitle
      key.dataset.keepFocus = `${place}:key:${row.pointer}`
      key.addEventListener('click', () => onExtract(row))
    }
    const optional =
      row.required === false ? el('span', 'font-mono text-xs text-faint', text('?')) : null
    if (optional) optional.title = t('scenario.chain.optional')

    const extract = actionButton('↳', extractTitle, () => onExtract(row))
    const check = onAssert ? actionButton('✓', assertTitle(row.label), () => onAssert(row)) : null
    const actions = el('div', 'flex shrink-0 gap-1', extract.node, check?.node)
    const hide = (node) => node.classList.add('invisible')
    if (row.dynamic) {
      hide(actions)
    } else {
      extract.button.dataset.extractPointer = row.pointer
      extract.button.dataset.keepFocus = `${place}:extract:${row.pointer}`
      if (check && row.container) {
        hide(check.node)
      } else if (check) {
        check.button.dataset.assertPointer = row.pointer
        check.button.dataset.keepFocus = `${place}:assert:${row.pointer}`
      }
    }
    const tree = el(
      'div',
      'flex items-center gap-2 min-w-0 grow',
      el('span', 'flex items-baseline shrink-0', key, optional),
      el(
        'span',
        'font-mono text-xs text-faint min-w-0 break-all',
        text(row.dynamic ? `: ${t('scenario.chain.dynamicKeys')}` : `: ${row.preview}`),
      ),
    )
    tree.style.paddingInlineStart = `${row.depth * INDENT_PX}px`
    const line = el(
      'div',
      'flex items-center gap-2 min-w-0 rounded-field px-1 py-0.5 hover:bg-base-100 focus-within:bg-base-100',
      actions,
      tree,
    )
    list.append(line)
  }
  return list
}

// daisyUI positions and reveals a tooltip (`:has(:focus-visible)`) from a wrapper: the class does
// not work on the button itself.
function actionButton(glyph, title, onClick) {
  const button = el('button', 'btn btn-xs btn-square font-normal', text(glyph))
  button.type = 'button'
  button.setAttribute('aria-label', title)
  button.addEventListener('click', onClick)
  const node = el('div', 'tooltip tooltip-right', button)
  node.dataset.tip = title
  return { node, button }
}

function extractBlock(step, { update, addExtract }) {
  const box = el(
    'div',
    'flex flex-col gap-1',
    el('span', 'text-xs font-bold uppercase text-subtle', text(t('scenario.chain.extracts'))),
  )
  step.extract.forEach((extract, index) => {
    const commit = (patch) =>
      update((next) => {
        next.extract = next.extract.map((row, i) => (i === index ? { ...row, ...patch(row) } : row))
      })

    const name = field(extract.name, t('scenario.chain.name'), 'w-32', (value) =>
      commit(() => ({ name: value.trim() })),
    )
    const header = extract.source === 'header'
    const query = typeof extract.query === 'string'
    const target = query
      ? field(extract.query, t('scenario.chain.query'), 'grow min-w-24', (value) =>
          commit(() => ({ query: value })),
        )
      : field(
          header ? extract.pointer : pointerToPath(extract.pointer),
          header ? t('scenario.chain.header') : t('scenario.chain.pointer'),
          'grow min-w-24',
          (value) => commit(() => ({ pointer: header ? value.trim() : pathToPointer(value) })),
        )
    const source = el('select', 'select select-xs w-auto')
    for (const value of ['body', 'header', 'query']) {
      const option = el('option', '', text(t(`scenario.chain.source.${value}`)))
      option.value = value
      option.selected = value === 'query' ? query : !query && extract.source === value
      source.append(option)
    }
    source.setAttribute('aria-label', t('scenario.chain.source'))
    source.addEventListener('change', () =>
      commit(() =>
        source.value === 'query'
          ? { source: 'body', query: '', pointer: undefined }
          : { source: source.value, query: undefined },
      ),
    )

    const persist = toggle(
      extract.persist,
      t('scenario.chain.persist'),
      t('scenario.chain.persistHelp'),
      (checked) =>
        commit((row) => ({
          persist: checked,
          sensitive: row.sensitive || (checked && row.name.startsWith('auth.')),
        })),
    )
    const sensitive = toggle(
      extract.sensitive,
      t('scenario.chain.sensitive'),
      t('scenario.chain.sensitiveHelp'),
      (checked) => commit(() => ({ sensitive: checked })),
    )
    const remove = iconButton(t('scenario.chain.remove'), () =>
      update((next) => (next.extract = next.extract.filter((_, i) => i !== index))),
    )
    const row = el(
      'div',
      'flex flex-wrap items-center gap-1',
      el('span', 'font-mono text-xs text-faint', text('{{')),
      name,
      el('span', 'font-mono text-xs text-faint', text('}} ←')),
      source,
      target,
      persist,
      sensitive,
      remove,
    )
    row.dataset.extractRow = String(index)
    box.append(row)
  })
  const add = el('button', 'btn btn-xs btn-ghost self-start', text(t('scenario.chain.addExtract')))
  add.type = 'button'
  add.dataset.addExtract = ''
  add.addEventListener('click', () => addExtract(''))
  box.append(add)
  return box
}

function expectBlock(step, { update }) {
  const assertions = step.expect?.assertions ?? []
  const commit = (mutate) =>
    update((next) => {
      const draft = { status: step.expect?.status, assertions: [...assertions] }
      mutate(draft)
      next.expect = normalizeExpect(draft)
    })
  const status = el('input', 'input input-xs w-24 font-mono')
  status.value = step.expect?.status === undefined ? '' : String(step.expect.status)
  status.placeholder = t('scenario.chain.statusAny')
  status.setAttribute('aria-label', t('scenario.chain.status'))
  status.addEventListener('change', () => commit((draft) => (draft.status = status.value.trim())))

  const timeout = el('input', 'input input-xs w-24 font-mono')
  timeout.type = 'number'
  timeout.min = '1'
  timeout.value = step.timeout === undefined ? '' : String(step.timeout)
  timeout.placeholder = t('scenario.chain.timeoutNone')
  timeout.setAttribute('aria-label', t('scenario.chain.timeout'))
  timeout.addEventListener('change', () =>
    update((next) => {
      const raw = timeout.value.trim()
      next.timeout = raw === '' ? undefined : Number(raw)
    }),
  )

  const box = el(
    'div',
    'flex flex-col gap-1',
    el(
      'div',
      'flex flex-wrap items-center gap-2',
      el('span', 'text-xs font-bold uppercase text-subtle', text(t('scenario.chain.expect'))),
      el('span', 'text-xs text-subtle', text(t('scenario.chain.status'))),
      status,
      el('span', 'text-xs text-subtle', text(t('scenario.chain.timeout'))),
      timeout,
    ),
  )
  assertions.forEach((assertion, index) => {
    const patch = (values) =>
      commit((draft) => {
        draft.assertions = draft.assertions.map((row, i) =>
          i === index ? { ...row, ...values(row) } : row,
        )
      })
    const target =
      assertion.op === 'matches'
        ? field(assertion.query ?? '', t('scenario.chain.query'), 'grow min-w-24', (value) =>
            patch(() => ({ query: value })),
          )
        : field(
            pointerToPath(assertion.pointer),
            t('scenario.chain.pointer'),
            'grow min-w-24',
            (value) => patch(() => ({ pointer: pathToPointer(value) })),
          )
    const op = el('select', 'select select-xs w-auto')
    for (const value of ['exists', 'equals', 'regex', 'matches']) {
      const option = el('option', '', text(t(`scenario.chain.op.${value}`)))
      option.value = value
      option.selected = assertion.op === value
      op.append(option)
    }
    op.setAttribute('aria-label', t('scenario.chain.op'))
    op.addEventListener('change', () => patch((row) => ({ op: op.value, value: row.value ?? '' })))
    const value =
      assertion.op === 'equals' || assertion.op === 'regex'
        ? field(
            assertion.value ?? '',
            assertion.op === 'regex' ? t('scenario.chain.pattern') : t('scenario.chain.value'),
            'w-28',
            (raw) => patch(() => ({ value: raw })),
          )
        : null
    const remove = iconButton(t('scenario.chain.remove'), () =>
      commit((draft) => {
        draft.assertions = draft.assertions.filter((_, i) => i !== index)
      }),
    )
    const row = el('div', 'flex flex-wrap items-center gap-1', target, op, value, remove)
    row.dataset.assertionRow = String(index)
    box.append(row)
  })
  const add = el(
    'button',
    'btn btn-xs btn-ghost self-start',
    text(t('scenario.chain.addAssertion')),
  )
  add.type = 'button'
  add.dataset.addAssertion = ''
  add.addEventListener('click', () =>
    commit((draft) => draft.assertions.push({ pointer: '', op: 'exists' })),
  )
  box.append(add)
  return box
}

function field(value, label, classes, onChange) {
  const input = el('input', `input input-xs font-mono ${classes}`)
  input.value = value ?? ''
  input.placeholder = label
  input.setAttribute('aria-label', label)
  // On `change`, not `input`: every write re-renders the view and would take the focus.
  input.addEventListener('change', () => onChange(input.value))
  return input
}

function toggle(checked, label, help, onChange) {
  const input = el('input', 'checkbox checkbox-xs')
  input.type = 'checkbox'
  input.checked = checked === true
  input.addEventListener('change', () => onChange(input.checked))
  const wrap = el('label', 'label text-xs gap-1 cursor-pointer', input, text(label))
  wrap.title = help
  return wrap
}

function iconButton(label, onClick) {
  const btn = el('button', 'btn btn-ghost btn-xs px-1 text-error', text('✕'))
  btn.type = 'button'
  btn.setAttribute('aria-label', label)
  btn.title = label
  btn.addEventListener('click', onClick)
  return btn
}

function uniqueName(extracts, wanted) {
  const taken = new Set(extracts.map((e) => e.name))
  if (!taken.has(wanted)) return wanted
  for (let i = 2; ; i += 1) {
    const candidate = `${wanted}${i}`
    if (!taken.has(candidate)) return candidate
  }
}
