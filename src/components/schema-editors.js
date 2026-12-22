import { t } from '../i18n/index.js'
import { fileBodyLabel } from '../openapi/body-kind.js'
import { coerceValue } from '../openapi/coerce.js'
import { listDelimiter, toValueEntries, toValueList } from '../openapi/params.js'
import { formatSample } from '../openapi/sample.js'
import { TOP_LAYER_SUPPORTED, anchoredList } from './anchored-list.js'
import { el, text } from './dom.js'

export const ENUM_COLLAPSE_THRESHOLD = 7

const MAX_COMPOSITE_DEPTH = 3

export function isFreeFormMap(schema) {
  return (
    schema?.kind === 'object' &&
    !schema.properties?.length &&
    !schema.circular &&
    !schema.readOnly &&
    !!schema.additionalProperties
  )
}

export function isEditableLeaf(schema, depth = 0) {
  if (!schema || schema.circular || schema.readOnly) return false
  if (schema.kind === 'composite') {
    const variants = schema.composite?.variants ?? []
    return (
      depth < MAX_COMPOSITE_DEPTH &&
      variants.length > 0 &&
      variants.every((v) => isEditableLeaf(v, depth + 1))
    )
  }
  return !['object', 'array', 'never'].includes(schema.kind)
}

function coerceLeaf(schema) {
  return (raw) => (raw === '' ? undefined : coerceValue(raw, schema))
}

export function leafField(schema, ariaLabel, onChange) {
  let field
  if (schema?.enum?.length > ENUM_COLLAPSE_THRESHOLD && TOP_LAYER_SUPPORTED) {
    return comboboxField(schema.enum, ariaLabel, onChange)
  }
  if (schema?.enum?.length || schema?.type === 'boolean') {
    field = el('select', 'select select-sm font-mono w-full block')
    const empty = el('option', '', text('—'))
    empty.value = ''
    field.append(empty)
    const values = schema?.enum ?? [true, false]
    for (const value of values) {
      const option = el('option', '', text(String(value)))
      option.value = String(value)
      field.append(option)
    }
    keepForeignValue(field, values)
  } else {
    field = el('input', 'input input-sm font-mono w-full block api-leaf')
    field.type = 'text'
    field.autocomplete = 'off'
    field.spellcheck = false
    field.setAttribute('autocapitalize', 'none')
    if (schema?.type === 'integer' || schema?.type === 'number') field.inputMode = 'decimal'
    // Never empty: `.api-leaf:not(:placeholder-shown)` marks filled fields, and without a
    // placeholder it matches empty ones too.
    const example = schema?.examples?.[0] ?? schema?.default ?? formatSample(schema?.format)
    field.placeholder = example === undefined ? ' ' : String(example)
  }
  field.setAttribute('aria-label', ariaLabel)
  field.addEventListener(field.tagName === 'SELECT' ? 'change' : 'input', onChange)
  return field
}

function keepForeignValue(select, values) {
  const known = new Set(['', ...values.map((value) => String(value))])
  const native = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')
  let foreign = null
  Object.defineProperty(select, 'value', {
    configurable: true,
    get: () => native.get.call(select),
    set: (next) => {
      const value = next === undefined || next === null ? '' : String(next)
      if (known.has(value)) {
        foreign?.remove()
        foreign = null
        select.removeAttribute('title')
      } else {
        if (!foreign) {
          foreign = el('option', '')
          select.append(foreign)
        }
        foreign.value = value
        foreign.textContent = value
        select.title = t('schema.enumOffList')
      }
      select.classList.toggle('select-warning', foreign !== null)
      native.set.call(select, value)
    },
  })
}

export function paramField(schema, ariaLabel, onChange, { structured = true, param = null } = {}) {
  if (structured && schema?.kind === 'array' && isEditableLeaf(schema.items)) {
    return arrayParamField(schema, ariaLabel, onChange, param)
  }
  if (structured && schema?.kind === 'object' && schema.properties?.length) {
    return objectParamField(schema, ariaLabel, onChange, param)
  }
  const field = leafField(schema, ariaLabel, onChange)
  return {
    element: field,
    multi: false,
    getValue: () => field.value,
    setValue: (value) => {
      const next = Array.isArray(value) ? value.join(listDelimiter(param)) : (value ?? '')
      if (field.value !== next) field.value = next
    },
    varInputs: () => [{ input: field, getValue: () => field.value }],
    focus: () => field.focus(),
  }
}

function objectParamField(schema, ariaLabel, onChange, param = null) {
  const fields = []
  const card = el('div', 'card card-border border-base-300 bg-base-100 p-2 flex flex-col gap-1')
  for (const prop of schema.properties) {
    if (prop.schema?.readOnly) continue
    const input = leafField(prop.schema, `${ariaLabel} ${prop.name}`, onChange)
    input.classList.add('grow')
    fields.push({ name: prop.name, input })
    card.append(
      el(
        'label',
        'flex items-center gap-2',
        el(
          'code',
          'font-mono text-xs text-subtle w-24 shrink-0 truncate',
          text(prop.name),
          prop.required ? el('span', 'text-error', text('*')) : null,
        ),
        input,
      ),
    )
  }
  const values = () =>
    Object.fromEntries(
      fields
        .filter(({ input }) => input.value !== '')
        .map(({ name, input }) => [name, input.value]),
    )
  return {
    element: card,
    multi: true,
    getValue: values,
    setValue: (value) => {
      // A hand-written scenario step still passes a serialized string.
      const next =
        value && typeof value === 'object' && !Array.isArray(value)
          ? value
          : Object.fromEntries(toValueEntries(param, value))
      for (const { name, input } of fields) {
        const item = next[name] === undefined || next[name] === null ? '' : String(next[name])
        if (input.value !== item) input.value = item
      }
    },
    varInputs: () => fields.map(({ input }) => ({ input, getValue: () => input.value })),
    focus: () => fields[0]?.input.focus(),
  }
}

function arrayParamField(schema, ariaLabel, onChange, param = null) {
  const rows = []
  const rowsBox = el('div', 'flex flex-col gap-1')
  const box = el('div', 'flex flex-col gap-1', rowsBox)
  const addRow = (value = '') => {
    const input = leafField(schema.items, ariaLabel, onChange)
    input.classList.add('grow')
    input.value = value
    const remove = el('button', 'btn btn-ghost btn-xs px-1 shrink-0', text('✕'))
    remove.type = 'button'
    remove.title = t('doc.removeItem')
    remove.setAttribute('aria-label', t('doc.removeItem'))
    const row = el('div', 'flex items-center gap-1', input, remove)
    remove.addEventListener('click', () => {
      rows.splice(rows.indexOf(input), 1)
      row.remove()
      if (!rows.length) addRow()
      onChange()
    })
    rows.push(input)
    rowsBox.append(row)
    return input
  }
  const add = el(
    'button',
    'btn btn-soft btn-primary btn-xs self-start',
    text(`+ ${t('doc.addItem')}`),
  )
  add.type = 'button'
  add.addEventListener('click', () => addRow().focus())
  box.append(add)
  addRow()

  const values = () => rows.map((input) => input.value).filter((value) => value !== '')
  return {
    element: box,
    multi: true,
    getValue: values,
    // Rebuilds only on a real difference: otherwise the caret of an ongoing input would move.
    setValue: (value) => {
      // A hand-written scenario step still passes a serialized string.
      const next = (
        Array.isArray(value) ? value.map((item) => String(item ?? '')) : toValueList(param, value)
      ).filter((item) => item !== '')
      if (JSON.stringify(next) === JSON.stringify(values())) return
      rows.length = 0
      rowsBox.replaceChildren()
      for (const item of next) addRow(item)
      if (!rows.length) addRow()
    },
    varInputs: () => rows.map((input) => ({ input, getValue: () => input.value })),
    focus: () => rows[0]?.focus(),
  }
}

let comboboxSeq = 0

function comboboxField(values, ariaLabel, onChange) {
  const options = values.map((value) => String(value))
  const id = `api-combobox-${++comboboxSeq}`
  const field = el('input', 'input input-sm font-mono w-full block api-leaf')
  field.type = 'text'
  field.autocomplete = 'off'
  field.placeholder = t('schema.enumFilter', { n: options.length })
  field.setAttribute('aria-label', ariaLabel)
  field.setAttribute('role', 'combobox')
  field.setAttribute('aria-autocomplete', 'list')
  field.setAttribute('aria-expanded', 'false')
  field.setAttribute('aria-controls', id)

  const popover = anchoredList()
  const list = popover.list
  list.id = id

  let shown = []
  let active = -1
  const isOpen = () => popover.isOpen()

  const validate = () => {
    const value = field.value.trim()
    const offList = value !== '' && !value.includes('{{') && !options.includes(value)
    field.classList.toggle('input-warning', offList)
    if (offList) field.title = t('schema.enumOffList')
    else field.removeAttribute('title')
  }
  // The doc↔panel sync writes `.value` without an event: only the accessor sees those writes.
  const nativeValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')
  Object.defineProperty(field, 'value', {
    configurable: true,
    get: () => nativeValue.get.call(field),
    set: (next) => {
      nativeValue.set.call(field, next)
      validate()
    },
  })

  const render = () => {
    const query = field.value.trim().toLowerCase()
    // An exact value shows the whole list, or no other option could be picked.
    shown =
      !query || options.some((option) => option.toLowerCase() === query)
        ? options
        : options.filter((option) => option.toLowerCase().includes(query))
    if (active < 0) active = shown.length ? Math.max(shown.indexOf(field.value), 0) : -1
    else active = shown.length ? Math.min(active, shown.length - 1) : -1
    list.replaceChildren(
      ...shown.map((option, index) => {
        const item = el('button', 'font-mono text-xs', text(option))
        item.type = 'button'
        item.id = `${id}-${index}`
        item.setAttribute('role', 'option')
        item.setAttribute('aria-selected', String(option === field.value))
        if (index === active) item.classList.add('menu-active')
        // Keeps the focus in the field: `focusout` would close the list before the click lands.
        item.addEventListener('mousedown', (event) => event.preventDefault())
        item.addEventListener('click', () => pick(option))
        return el('li', '', item)
      }),
    )
    list.append(
      shown.length
        ? el('li', 'menu-title text-xs', text(`${shown.length} / ${options.length}`))
        : el('li', 'menu-disabled', el('span', 'text-xs', text(t('schema.enumNoMatch')))),
    )
    if (active >= 0) field.setAttribute('aria-activedescendant', `${id}-${active}`)
    else field.removeAttribute('aria-activedescendant')
  }

  const open = () => {
    if (isOpen()) return
    render()
    popover.open(field, close)
    list.children[active]?.scrollIntoView({ block: 'nearest' })
    field.setAttribute('aria-expanded', 'true')
  }

  const close = () => {
    if (!isOpen()) return
    popover.close()
    active = -1
    field.setAttribute('aria-expanded', 'false')
    field.removeAttribute('aria-activedescendant')
  }

  const pick = (option) => {
    field.value = option
    close()
    field.focus()
    field.dispatchEvent(new Event('input'))
  }

  field.addEventListener('input', (event) => {
    validate()
    onChange()
    // Synthetic events (an enum chip, `pick()`) must not open the list.
    if (!event.isTrusted) return
    active = 0
    if (isOpen()) render()
    else open()
  })
  field.addEventListener('click', open)
  field.addEventListener('focusout', () => close())
  field.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (!isOpen()) return open()
      if (!shown.length) return
      active = (active + (event.key === 'ArrowDown' ? 1 : shown.length - 1)) % shown.length
      render()
      list.children[active]?.scrollIntoView({ block: 'nearest' })
    } else if (event.key === 'Enter' && isOpen() && active >= 0) {
      event.preventDefault()
      pick(shown[active])
    } else if (event.key === 'Escape' && isOpen()) {
      // Otherwise Escape also closes the panel or dropdown hosting the field.
      event.preventDefault()
      event.stopPropagation()
      close()
    } else if (event.key === 'Tab') {
      close()
    }
  })

  return field
}

const MAX_EDIT_DEPTH = 3

function collectEditor(schema, onChange, depth, label) {
  if (!schema || schema.circular || schema.readOnly || depth > MAX_EDIT_DEPTH) return null

  if (isEditableLeaf(schema)) {
    const field = leafField(schema, t('doc.tryItField', { name: label }), onChange)
    return {
      element: field,
      getValue: () => coerceLeaf(schema)(field.value),
      setValue: (value) => {
        field.value = value === undefined || value === null ? '' : String(value)
      },
    }
  }

  if (schema.kind === 'object' && !schema.properties?.length && schema.additionalProperties) {
    const valueSchema =
      typeof schema.additionalProperties === 'object'
        ? schema.additionalProperties
        : { kind: 'any' }
    if (!collectEditor(valueSchema, () => {}, depth + 1, label)) return null
    const rows = []
    const rowsBox = el('div', 'flex flex-col gap-2')
    const box = el('div', 'flex flex-col gap-2 grow', rowsBox)
    const addRow = (name = '') => {
      const key = el('input', 'input input-sm font-mono w-32 shrink-0')
      key.type = 'text'
      key.value = name
      key.placeholder = t('schema.mapKey')
      key.setAttribute('aria-label', `${label} ${t('schema.mapKey')}`)
      key.addEventListener('input', onChange)
      const child = collectEditor(valueSchema, onChange, depth + 1, label)
      child.element.classList.add('grow')
      const remove = el('button', 'btn btn-ghost btn-xs px-1 shrink-0', text('✕'))
      remove.type = 'button'
      remove.title = t('doc.removeItem')
      remove.setAttribute('aria-label', t('doc.removeItem'))
      const row = { key, child }
      const rowEl = el('div', 'flex items-start gap-1', key, child.element, remove)
      remove.addEventListener('click', () => {
        rows.splice(rows.indexOf(row), 1)
        rowEl.remove()
        onChange()
      })
      rows.push(row)
      rowsBox.append(rowEl)
      return row
    }
    const add = el(
      'button',
      'btn btn-soft btn-primary btn-xs self-start',
      text(`+ ${t('schema.addKey')}`),
    )
    add.type = 'button'
    add.addEventListener('click', () => addRow().key.focus())
    box.append(add)
    return {
      element: box,
      getValue: () => {
        const obj = {}
        for (const { key, child } of rows) {
          const value = child.getValue()
          if (key.value !== '' && value !== undefined) obj[key.value] = value
        }
        return Object.keys(obj).length ? obj : undefined
      },
      setValue: (value) => {
        rows.length = 0
        rowsBox.replaceChildren()
        for (const [name, item] of Object.entries(value ?? {})) addRow(name).child.setValue(item)
      },
    }
  }

  if (schema.kind === 'object') {
    const children = []
    const card = el(
      'div',
      'card card-border border-base-300 bg-base-100 grow p-2 flex flex-col gap-1',
    )
    for (const prop of schema.properties ?? []) {
      const child = collectEditor(prop.schema, onChange, depth + 1, `${label}.${prop.name}`)
      if (!child) continue
      children.push({ name: prop.name, child })
      card.append(
        el(
          'label',
          'flex items-start gap-2',
          el(
            'code',
            'font-mono text-xs text-subtle w-24 shrink-0 truncate pt-1.5',
            text(prop.name),
          ),
          child.element,
        ),
      )
    }
    if (!children.length) return null
    return {
      element: card,
      getValue: () => {
        const obj = {}
        for (const { name, child } of children) {
          const value = child.getValue()
          if (value !== undefined) obj[name] = value
        }
        return Object.keys(obj).length ? obj : undefined
      },
      setValue: (value) => {
        for (const { name, child } of children) child.setValue(value?.[name])
      },
    }
  }

  if (schema.kind === 'array' && schema.tupleItems?.length) {
    const slots = schema.tupleItems.map((item, index) =>
      collectEditor(item, onChange, depth + 1, `${label}[${index}]`),
    )
    if (slots.some((slot) => !slot)) return null
    const box = el('div', 'flex flex-col gap-2 grow')
    slots.forEach((slot, index) => {
      slot.element.classList.add('grow')
      box.append(
        el(
          'div',
          'flex items-start gap-2',
          el('span', 'font-mono text-xs text-subtle pt-1.5 w-4 shrink-0', text(String(index))),
          slot.element,
        ),
      )
    })
    return {
      element: box,
      // An empty slot becomes `null`: dropping it would shift the next items onto the wrong type.
      getValue: () => {
        const values = slots.map((slot) => slot.getValue())
        return values.some((value) => value !== undefined)
          ? values.map((value) => value ?? null)
          : undefined
      },
      setValue: (value) => {
        slots.forEach((slot, index) => {
          slot.setValue(Array.isArray(value) ? value[index] : undefined)
        })
      },
    }
  }

  if (schema.kind === 'array') {
    if (!collectEditor(schema.items, () => {}, depth + 1, label)) return null
    const rows = []
    const rowsBox = el('div', 'flex flex-col gap-2')
    const box = el('div', 'flex flex-col gap-2 grow', rowsBox)
    const addRow = () => {
      const child = collectEditor(schema.items, onChange, depth + 1, label)
      child.element.classList.add('grow')
      const remove = el('button', 'btn btn-ghost btn-xs px-1 shrink-0', text('✕'))
      remove.type = 'button'
      remove.title = t('doc.removeItem')
      const rowEl = el('div', 'flex items-start gap-1', child.element, remove)
      remove.addEventListener('click', () => {
        rows.splice(rows.indexOf(child), 1)
        rowEl.remove()
        onChange()
      })
      rows.push(child)
      rowsBox.append(rowEl)
      return child
    }
    const add = el(
      'button',
      'btn btn-soft btn-primary btn-xs self-start',
      text(`+ ${t('doc.addItem')}`),
    )
    add.type = 'button'
    add.addEventListener('click', () => addRow())
    box.append(add)
    return {
      element: box,
      getValue: () => {
        const values = rows.map((row) => row.getValue()).filter((v) => v !== undefined)
        return values.length ? values : undefined
      },
      setValue: (value) => {
        rows.length = 0
        rowsBox.replaceChildren()
        for (const item of Array.isArray(value) ? value : []) addRow().setValue(item)
      },
    }
  }

  return null
}

export function dispatchEditor(schema, path, registry = null) {
  let editor = null
  const emit = () => {
    editor.element.dispatchEvent(
      new CustomEvent('tryit-edit', {
        bubbles: true,
        detail: { kind: 'body', path, value: editor.getValue() },
      }),
    )
  }
  editor = collectEditor(schema, emit, 0, path.join('.'))
  if (!editor) return null
  const box = el('div', `mt-2 ${isEditableLeaf(schema) ? 'max-w-60' : 'max-w-md'}`, editor.element)
  if (registry) registry[JSON.stringify(path)] = { element: box, setValue: editor.setValue }
  const leaf = isEditableLeaf(schema) ? editor.element : null
  return {
    element: box,
    leaf,
    setLeaf: leaf
      ? (value) => {
          leaf.value = String(value)
          emit()
        }
      : null,
  }
}

export function fileEditor(path, registry = null) {
  const input = el('input', 'file-input file-input-sm w-full')
  input.type = 'file'
  input.setAttribute('aria-label', t('tryit.bodyFilePick'))
  const chip = el('div', 'text-xs font-mono text-subtle break-all mt-1')
  input.addEventListener('change', () => {
    input.dispatchEvent(
      new CustomEvent('tryit-edit', {
        bubbles: true,
        detail: {
          kind: 'body-file',
          name: path.length ? path[path.length - 1] : null,
          file: input.files[0] ?? null,
        },
      }),
    )
  })
  const box = el('div', 'mt-2 max-w-md', input, chip)
  if (registry) {
    registry[JSON.stringify(path)] = {
      element: box,
      setValue: (file) => {
        chip.textContent = file ? fileBodyLabel(file) : ''
      },
    }
  }
  return { element: box, leaf: null, setLeaf: null }
}
