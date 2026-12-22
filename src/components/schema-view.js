import { t } from '../i18n/index.js'
import { isFileSchema } from '../openapi/body-kind.js'
import { defaultVariant } from '../openapi/model.js'
import { sampleValue } from '../openapi/sample.js'
import { changeBadge } from './change-badge.js'
import { el, text } from './dom.js'
import { externalDocsLink } from './external-docs.js'
import { markdownInline } from './markdown.js'
import {
  ENUM_COLLAPSE_THRESHOLD,
  dispatchEditor,
  fileEditor,
  isEditableLeaf,
  isFreeFormMap,
} from './schema-editors.js'

const MAX_AUTO_DEPTH = 3

export function schemaTree(node, depth = 0, options = {}) {
  return renderNode(node, depth, options)
}

const descriptive = (options, extra = {}) => ({
  xml: options.xml,
  values: options.values,
  ...extra,
})

function renderNode(node, depth, options = {}) {
  if (!node) return el('div')
  const base = baseNode(node, depth, options)
  const panes = keywordPanes(node, depth, options)
  return panes ? el('div', '', base, panes) : base
}

function baseNode(node, depth, options) {
  switch (node.kind) {
    case 'object':
      return objectNode(node, depth, options)
    case 'array':
      return arrayNode(node, depth, options)
    case 'composite':
      return compositeNode(node, depth, options)
    default:
      return primitiveNode(node, options)
  }
}

function keywordPanes(node, depth, options = {}) {
  const panes = []
  const pane = (label, schema) =>
    panes.push(
      el(
        'div',
        'mt-2',
        el('div', 'text-xs font-semibold text-subtle', text(`${label} — ${typeLabel(schema)}`)),
        nested(schema, depth + 1, descriptive(options)),
      ),
    )
  for (const branch of ['if', 'then', 'else']) {
    if (node.conditional?.[branch]) pane(t(`schema.${branch}`), node.conditional[branch])
  }
  if (node.not) pane(t('schema.not'), node.not)
  for (const { name, schema } of node.dependentSchemas ?? []) {
    pane(t('schema.dependentSchemas', { name }), schema)
  }
  return panes.length ? el('div', '', ...panes) : null
}

function hasKeywordPanes(node) {
  return Boolean(node?.conditional || node?.not || node?.dependentSchemas?.length)
}

function objectNode(node, depth, options = {}) {
  const box = el('div', '')
  if (depth === 0) {
    const chips = chipsLine(node, descriptive(options))
    if (chips) box.append(chips)
  }
  if (options.editable && isFreeFormMap(node)) {
    const editor = dispatchEditor(node, options.path ?? [], options.editors)
    if (editor) box.append(editor.element)
  }
  const rowOptions = node.discriminator
    ? { ...options, discriminatorProp: node.discriminator.propertyName }
    : options
  for (const prop of node.properties ?? []) box.append(propertyRow(prop, depth, rowOptions))
  for (const { pattern, schema } of node.patternProperties ?? []) {
    box.append(
      propertyRow(
        { name: pattern, required: false, schema, pattern: true },
        depth,
        descriptive(options),
      ),
    )
  }
  if (node.additionalProperties && typeof node.additionalProperties === 'object') {
    box.append(
      propertyRow(
        { name: t('schema.additionalProps'), required: false, schema: node.additionalProperties },
        depth,
        descriptive(options),
      ),
    )
  }
  if (!box.childElementCount)
    box.append(
      chipsLine(node, descriptive(options)) ??
        el('span', 'text-xs text-faint', text(typeLabel(node))),
    )
  return box
}

function arrayNode(node, depth, options = {}) {
  const box = el('div', '', el('div', 'text-xs font-mono text-subtle', text(typeLabel(node))))
  const chips = chipsLine(node, descriptive(options))
  if (chips) box.append(chips)
  if (options.editable) {
    const editor = dispatchEditor(node, options.path ?? [], options.editors)
    if (editor) box.append(editor.element)
  }
  if (node.tupleItems?.length) {
    const positions = el('div', 'mt-2 border-s-2 border-base-300 ps-4')
    for (const [index, item] of node.tupleItems.entries()) {
      positions.append(
        propertyRow({ name: String(index), schema: item }, depth + 1, descriptive(options)),
      )
    }
    box.append(positions)
  }
  if (isComplex(node.items)) {
    box.append(
      nested(
        node.items,
        depth + 1,
        depth === 0
          ? descriptive(options, {
              topRows: true,
              changes: options.changes,
              values: valuesAt(options, 0),
            })
          : descriptive(options, { values: valuesAt(options, 0) }),
      ),
    )
  }
  return box
}

function compositeNode(node, depth, options = {}) {
  const { keyword, variants } = node.composite
  const labels = { oneOf: t('schema.oneOf'), anyOf: t('schema.anyOf'), allOf: t('schema.allOf') }
  const keys = discriminatorKeys(node)
  const box = el(
    'div',
    '',
    el(
      'div',
      'flex flex-wrap items-center gap-1',
      el('span', 'badge badge-ghost badge-sm', text(labels[keyword] ?? keyword)),
      node.discriminator
        ? el(
            'span',
            'badge badge-ghost badge-sm font-mono',
            text(`${t('schema.discriminator')}: ${node.discriminator.propertyName}`),
          )
        : null,
    ),
  )
  const label = (index) => {
    const entry = keys.get(index)
    const name = entry?.key ?? schemaLabel(variants[index]) ?? t('schema.variant', { n: index + 1 })
    return entry?.default ? `${name} (${t('schema.default')})` : name
  }
  const variantOptions = (index) => {
    const next = depth === 0 ? { ...options, topRows: true } : { ...options }
    if (!node.discriminator) return next
    next.discriminatorProp = node.discriminator.propertyName
    if (options.editable) next.discriminatorKey = keys.get(index)?.key
    return next
  }
  if (options.editable && node.discriminator && variants.length > 1) {
    box.append(...variantPicker(node, depth, options, label, variantOptions))
    return box
  }
  variants.forEach((variant, i) => {
    const block = el(
      'div',
      'mt-2',
      el('div', 'text-xs font-semibold text-subtle', text(`${label(i)} — ${typeLabel(variant)}`)),
      nested(variant, depth + 1, variantOptions(i)),
    )
    box.append(block)
  })
  return box
}

function discriminatorKeys(node) {
  const keys = new Map()
  for (const entry of node.discriminator?.mapping ?? []) {
    if (entry.variantIndex !== null && !keys.has(entry.variantIndex)) {
      keys.set(entry.variantIndex, entry)
    }
  }
  return keys
}

function variantPicker(node, depth, options, label, variantOptions) {
  const { variants } = node.composite
  const { propertyName } = node.discriminator
  const keys = discriminatorKeys(node)
  const start = defaultVariant(node)?.index ?? 0
  const select = el('select', 'select select-sm w-auto font-mono mt-2')
  variants.forEach((variant, index) => {
    const option = el('option', '', text(`${label(index)} — ${typeLabel(variant)}`))
    option.value = String(index)
    select.append(option)
  })
  select.value = String(start)
  select.setAttribute('aria-label', t('schema.discriminatorPick', { name: propertyName }))

  const slot = el('div', '')
  let owned = []
  let shown = start
  const mount = (index) => {
    const before = new Set(Object.keys(options.editors ?? {}))
    const subtree = nested(variants[index], depth + 1, variantOptions(index))
    owned = Object.keys(options.editors ?? {}).filter((key) => !before.has(key))
    slot.replaceChildren(subtree)
    shown = index
  }
  mount(start)

  const switchTo = (index, { emit = false } = {}) => {
    const dropped = owned
    for (const key of dropped) delete options.editors?.[key]
    mount(index)
    if (emit) {
      const send = (path, value) =>
        select.dispatchEvent(
          new CustomEvent('tryit-edit', { bubbles: true, detail: { kind: 'body', path, value } }),
        )
      for (const key of dropped) send(JSON.parse(key), undefined)
      const key = keys.get(index)?.key
      if (key !== undefined) send([...(options.path ?? []), propertyName], key)
    }
    options.onEditorsChanged?.()
  }

  select.addEventListener('change', () => switchTo(Number(select.value), { emit: true }))

  if (options.variantPickers) {
    const indexByKey = new Map()
    for (const [index, entry] of keys) indexByKey.set(entry.key, index)
    options.variantPickers[JSON.stringify(options.path ?? [])] = {
      element: select,
      setValue: (value) => {
        const index = indexByKey.get(value?.[propertyName])
        if (index === undefined || index === shown) return
        select.value = String(index)
        switchTo(index)
      },
    }
  }
  return [select, slot]
}

function primitiveNode(node, options = {}) {
  const box = el(
    'div',
    'flex flex-col gap-1',
    el('span', 'text-xs font-mono text-subtle', text(typeLabel(node))),
  )
  const description = markdownInline(node.description)
  if (description) box.append(el('div', 'text-sm', description))
  const chips = chipsLine(node, descriptive(options))
  if (chips) box.append(chips)
  return box
}

function propertyRow(prop, depth, options = {}) {
  const schema = prop.schema
  const isDiscriminator = options.discriminatorProp === prop.name
  const top = depth === 0 || options.topRows === true
  const head = rowHead(
    fieldName(prop.name),
    prop.required ? requiredMark() : null,
    prop.pattern ? el('span', 'badge badge-ghost badge-xs', text(t('schema.patternKey'))) : null,
    isDiscriminator
      ? el('span', 'badge badge-primary badge-outline badge-xs', text(t('schema.discriminator')))
      : null,
    fieldType(schema),
    schema?.deprecated ? deprecatedMark() : null,
    schema?.circular
      ? el('span', 'badge badge-ghost badge-xs', text(`↻ ${t('schema.recursive')}`))
      : null,
    top ? changeBadge(options.changes?.(prop.name)) : null,
  )
  const info = el('div', 'min-w-0', head)
  const description = markdownInline(schema?.description)
  if (description) info.append(el('div', 'text-sm text-subtle mt-0.5', description))
  const childPath = [...(options.path ?? []), prop.name]
  let editor = null
  let file = false
  if (options.editable && options.fileEditors && isFileSchema(schema)) {
    // Only a multipart body provides `fileEditors`: in a JSON body, `format: binary` is a base64
    // string to type.
    editor = fileEditor(childPath, options.fileEditors)
    file = true
  } else if (
    options.editable &&
    (isEditableLeaf(schema) || schema?.kind === 'array' || isFreeFormMap(schema))
  ) {
    editor = dispatchEditor(schema, childPath, options.editors)
  }
  if (isDiscriminator && editor?.leaf && options.discriminatorKey !== undefined) {
    editor.leaf.value = options.discriminatorKey
    editor.leaf.disabled = true
    editor.leaf.title = t('schema.discriminatorLocked')
  }
  const chips = chipsLine(
    schema,
    descriptive(options, { onEnumPick: editor?.setLeaf ?? undefined }),
  )
  if (chips) info.append(chips)
  let value = null
  const below = []
  if (editor) {
    if (file || fitsValueCell(schema)) value = editor.element
    else below.push(editor.element)
  } else if (options.values && !isComplex(schema)) {
    value = exampleCell(schema, valuesAt(options, prop.name)?.at)
  }
  if (isComplex(schema)) {
    let childOptions =
      schema?.kind === 'array' || isFreeFormMap(schema)
        ? descriptive(options)
        : options.editable
          ? { ...options, path: childPath }
          : options
    if (childOptions.topRows) childOptions = { ...childOptions, topRows: false }
    // `changes` is keyed by top-level names: passed down, it would mark a sub-property of the
    // same name.
    if (childOptions.changes) childOptions = { ...childOptions, changes: null }
    // The discriminator names a property of this object: a sub-object can have one of the same
    // name.
    if (childOptions.discriminatorProp !== undefined) {
      childOptions = { ...childOptions, discriminatorProp: undefined, discriminatorKey: undefined }
    }
    if (options.values) childOptions = { ...childOptions, values: valuesAt(options, prop.name) }
    below.push(nested(schema, depth + 1, childOptions))
  }
  return fieldRow(top ? 'api-schema-row py-row api-row' : 'py-2 api-row', info, value, below)
}

function fitsValueCell(schema) {
  if (isEditableLeaf(schema)) return true
  return schema?.kind === 'array' && !schema.tupleItems?.length && isEditableLeaf(schema.items)
}

function valuesAt(options, key) {
  if (!options.values) return undefined
  const at = options.values.at
  return { at: at !== null && typeof at === 'object' ? at[key] : undefined }
}

export function exampleCell(schema, declared) {
  const value = declared !== undefined ? declared : sampleValue(schema, { forResponse: true })
  if (value === undefined || value === '') return null
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) return null
  const shown = JSON.stringify(value)
  const cell = el('code', 'block font-mono text-sm text-subtle truncate', text(shown))
  cell.title = shown
  return cell
}

function nested(schema, depth, options = {}) {
  const box = el('div', 'mt-2 border-s-2 border-base-300 ps-4')
  if (depth < MAX_AUTO_DEPTH && !schema.circular) {
    box.append(renderNode(schema, depth, options))
  } else {
    const btn = el(
      'button',
      'btn btn-xs btn-soft gap-1.5 font-normal',
      el('span', 'text-subtle', text('▸')),
      text(`${t('schema.expand')} — ${typeLabel(schema)}`),
    )
    btn.type = 'button'
    btn.addEventListener('click', () => {
      box.replaceChildren(renderNode(schema, 0, options))
      options.onEditorsChanged?.()
    })
    box.append(btn)
  }
  return box
}

function isComplex(schema) {
  if (!schema) return false
  if (schema.circular) return true
  if (hasKeywordPanes(schema)) return true
  return (
    schema.kind === 'object' ||
    schema.kind === 'composite' ||
    (schema.kind === 'array' && (schema.tupleItems?.length > 0 || isComplex(schema.items)))
  )
}

function schemaLabel(node) {
  return node?.title ?? node?.schemaName ?? null
}

export function typeLabel(node) {
  if (!node) return ''
  if (node.kind === 'composite') return node.composite.keyword
  if (node.kind === 'never') return 'never'
  let base = node.types ? node.types.join(' | ') : (node.type ?? 'any')
  const positionLabel = (item) =>
    schemaLabel(item) ?? (item?.kind === 'composite' ? item.composite.keyword : item?.type) ?? 'any'
  if (node.kind === 'array') {
    base = node.tupleItems?.length
      ? `tuple[${node.tupleItems.map(positionLabel).join(', ')}]`
      : `array<${positionLabel(node.items)}>`
  }
  if (node.format) base += ` (${node.format})`
  if (node.nullable) base += ' | null'
  return base
}

export function fieldRow(className, info, value, below = [], tag = 'div') {
  const row = el(
    tag,
    `${className} @xl:grid @xl:grid-cols-[minmax(0,1fr)_16rem] @xl:gap-x-6 @xl:items-center`,
    info,
  )
  if (value) {
    value.classList.add('mt-2', '@xl:mt-0')
    row.append(value)
  } else {
    info.classList.add('@xl:col-span-2')
  }
  for (const element of below) {
    element.classList.add('@xl:col-span-2')
    row.append(element)
  }
  return row
}

export function rowHead(...children) {
  return el('div', 'flex flex-wrap items-baseline gap-x-2 gap-y-1', ...children)
}

export function fieldName(name) {
  return el('code', 'font-mono text-sm font-semibold', text(name))
}

export function fieldType(schema) {
  return el('span', 'text-xs font-mono text-subtle', text(typeLabel(schema)))
}

export function requiredMark() {
  const mark = el(
    'span',
    '-ms-1 text-error font-semibold',
    el('span', '', text('*')),
    el('span', 'sr-only', text(t('doc.required'))),
  )
  mark.firstChild.setAttribute('aria-hidden', 'true')
  mark.title = t('doc.required')
  return mark
}

export function deprecatedMark() {
  return el('span', 'badge badge-ghost badge-xs line-through', text(t('doc.deprecated')))
}

const XML_NODE_LABEL = {
  attribute: 'schema.xmlAttribute',
  text: 'schema.xmlText',
  cdata: 'schema.xmlCdata',
  none: 'schema.xmlNone',
}

function xmlChip(node) {
  const xml = node.xml
  if (!xml) return ''
  const name = xml.name ? `<${xml.prefix ? `${xml.prefix}:` : ''}${xml.name}>` : ''
  const label =
    xml.nodeType === 'element'
      ? node.kind === 'array'
        ? 'schema.xmlWrapped'
        : null
      : XML_NODE_LABEL[xml.nodeType]
  return [name, label ? t(label) : '', xml.namespace].filter(Boolean).join(' ')
}

export function chipsLine(node, { onEnumPick, xml = false } = {}) {
  if (!node) return null
  const chips = []
  const chip = (label, mono = true) =>
    chips.push(el('span', `badge badge-ghost badge-sm ${mono ? 'font-mono' : ''}`, text(label)))

  if (node.enum) {
    const hidden = []
    const list = node.enumDescriptions ? el('ul', 'basis-full flex flex-col gap-1') : null
    if (list) chips.push(list)
    for (const [index, value] of node.enum.entries()) {
      let element
      if (onEnumPick) {
        element = el(
          'button',
          'badge badge-ghost badge-sm font-mono cursor-pointer transition-colors hover:bg-primary/10 hover:border-primary/40 hover:text-primary',
          text(JSON.stringify(value)),
        )
        element.type = 'button'
        element.title = t('doc.enumPick')
        element.addEventListener('click', () => onEnumPick(value))
      } else {
        element = el('span', 'badge badge-ghost badge-sm font-mono', text(JSON.stringify(value)))
      }
      if (list) {
        const description = markdownInline(node.enumDescriptions[index])
        element = el(
          'li',
          'flex items-baseline gap-2',
          element,
          description ? el('span', 'text-sm', description) : null,
        )
      }
      if (node.enum.length > ENUM_COLLAPSE_THRESHOLD && index >= ENUM_COLLAPSE_THRESHOLD) {
        element.classList.add('hidden')
        hidden.push(element)
      }
      if (list) list.append(element)
      else chips.push(element)
    }
    if (hidden.length) {
      const more = t('schema.enumShowMore', { n: hidden.length })
      const toggle = el(
        'button',
        'badge badge-outline badge-sm cursor-pointer transition-colors hover:bg-base-200',
        text(more),
      )
      toggle.type = 'button'
      toggle.setAttribute('aria-expanded', 'false')
      toggle.addEventListener('click', () => {
        const expanded = toggle.getAttribute('aria-expanded') === 'true'
        for (const element of hidden) element.classList.toggle('hidden', expanded)
        toggle.setAttribute('aria-expanded', String(!expanded))
        toggle.textContent = expanded ? more : t('schema.enumShowLess')
      })
      if (list) list.append(el('li', '', toggle))
      else chips.push(toggle)
    }
  }
  if (node.default !== undefined)
    chip(`${t('schema.default')}: ${JSON.stringify(node.default)}`, false)
  if (node.minimum !== undefined) chip(`≥ ${node.minimum}`)
  if (node.exclusiveMinimum !== undefined) chip(`> ${node.exclusiveMinimum}`)
  if (node.maximum !== undefined) chip(`≤ ${node.maximum}`)
  if (node.exclusiveMaximum !== undefined) chip(`< ${node.exclusiveMaximum}`)
  if (node.multipleOf !== undefined) chip(`× ${node.multipleOf}`)
  if (node.minLength !== undefined || node.maxLength !== undefined) {
    chip(`${t('schema.length')} ${node.minLength ?? 0}–${node.maxLength ?? '∞'}`, false)
  }
  if (node.pattern) chip(`/${node.pattern}/`)
  if (node.minItems !== undefined || node.maxItems !== undefined) {
    chip(`${t('schema.items')} ${node.minItems ?? 0}–${node.maxItems ?? '∞'}`, false)
  }
  if (node.uniqueItems) chip(t('schema.unique'), false)
  if (node.contains) {
    const bounds =
      node.minContains !== undefined || node.maxContains !== undefined
        ? ` ${node.minContains ?? 0}–${node.maxContains ?? '∞'}`
        : ''
    chip(`${t('schema.contains')} ${typeLabel(node.contains)}${bounds}`, false)
  }
  if (node.readOnly) chip(t('schema.readOnly'), false)
  if (node.writeOnly) chip(t('schema.writeOnly'), false)
  if (node.additionalProperties === false) chip(t('schema.noAdditionalProps'), false)
  if (node.propertyNames) {
    const shape = node.propertyNames.pattern
      ? `/${node.propertyNames.pattern}/`
      : typeLabel(node.propertyNames)
    chip(`${t('schema.propertyNames')}: ${shape}`, false)
  }
  for (const [name, names] of Object.entries(node.dependentRequired ?? {})) {
    chip(`${t('schema.dependentRequired')}: ${name} → ${names.join(', ')}`, false)
  }
  if (node.unevaluatedProperties === false) chip(t('schema.noUnevaluatedProps'), false)
  else if (typeof node.unevaluatedProperties === 'object')
    chip(`${t('schema.unevaluatedProps')}: ${typeLabel(node.unevaluatedProperties)}`, false)
  if (node.unevaluatedItems === false) chip(t('schema.noUnevaluatedItems'), false)
  else if (typeof node.unevaluatedItems === 'object')
    chip(`${t('schema.unevaluatedItems')}: ${typeLabel(node.unevaluatedItems)}`, false)
  if (node.discriminator && node.kind !== 'composite') {
    const targets = node.discriminator.mapping.map((entry) => entry.key).join(', ')
    chip(`${t('schema.discriminator')}: ${node.discriminator.propertyName} → ${targets}`, false)
  }
  const externalDocs = externalDocsLink(
    node.externalDocs,
    'badge badge-ghost badge-sm gap-1 transition-colors hover:border-primary/40 hover:text-primary',
  )
  if (externalDocs) chips.push(externalDocs)
  if (node.contentEncoding) chip(`${t('schema.contentEncoding')}: ${node.contentEncoding}`, false)
  if (node.contentMediaType)
    chip(`${t('schema.contentMediaType')}: ${node.contentMediaType}`, false)
  const xmlShape = xml ? xmlChip(node) : ''
  if (xmlShape) chip(`${t('schema.xml')} ${xmlShape}`, false)

  if (!chips.length) return null
  return el('div', 'flex flex-wrap gap-1 mt-1', ...chips)
}
