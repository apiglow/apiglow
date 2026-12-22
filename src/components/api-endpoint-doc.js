import { parseBodyTemplate } from '../env/json-template.js'
import { toEndpointMarkdown } from '../export/endpoint-markdown.js'
import { t } from '../i18n/index.js'
import { suggestedVariables } from '../openapi/auth.js'
import { bodyKind, isFieldsKind } from '../openapi/body-kind.js'
import { bodyPropKey, paramFieldKey, responseFieldKey, responsePropKey } from '../openapi/diff.js'
import { drivableFlows } from '../openapi/oauth.js'
import { displayableExample, exampleText, isExternalExample } from '../openapi/examples.js'
import { isMultiValue, isObjectValue } from '../openapi/params.js'
import { effectiveBaseUrl } from '../openapi/request-builder.js'
import { serverAddress } from '../openapi/servers.js'
import { isXmlMedia } from '../openapi/sample-xml.js'
import { opHash } from '../router.js'
import { readHeaderMemory } from '../storage/header-memory.js'
import { linkTabPanel, scrollBlock, wireTablist } from './a11y.js'
import { platformNotes, schemeLocation, schemeTypeLabel } from './auth-labels.js'
import { changeBadge, changeDot } from './change-badge.js'
import { confirmed, hoverCopyButton, writeClipboard } from './copy-button.js'
import { copyPageMenu } from './copy-page-menu.js'
import { el, externalLink, scrollToAnchor, text, tooltipText } from './dom.js'
import { externalDocsLink } from './external-docs.js'
import { pagerSection } from './pager.js'
import { ANCHOR_SVG, CHECK_SVG, INFO_SVG } from './icons.js'
import { highlightCode, markdownBlock, markdownInline } from './markdown.js'
import { methodBadgeClass, methodTint, statusColorClass } from './method-colors.js'
import { fileEditor, paramField } from './schema-editors.js'
import {
  chipsLine,
  deprecatedMark,
  exampleCell,
  fieldName,
  fieldRow,
  fieldType,
  requiredMark,
  rowHead,
  schemaTree,
} from './schema-view.js'

const PARAM_LOCATIONS = ['path', 'query', 'querystring', 'header', 'cookie']

class ApiEndpointDoc extends HTMLElement {
  #op = null
  #security = null
  #baseUrl = ''
  #anchor = null
  #pager = null
  set pager(pager) {
    this.#pager = pager
  }
  #paramInputs = {}
  #bodyEditors = {}
  #bodyFileEditors = {}
  #bodyMedia = {}
  #authRows = {}
  #bodyVariants = {}
  #tryItValues = null
  #applying = false

  set operation(op) {
    this.#op = op
    this.#scheduleRender()
  }

  set anchor(anchor) {
    this.#anchor = anchor
    this.#scrollToAnchor()
  }

  set security(security) {
    this.#security = security
    this.#scheduleRender()
  }

  #credentialsResolver = null
  set credentialsResolver(resolver) {
    this.#credentialsResolver = resolver
    this.#scheduleRender()
  }

  #exportBaseUrl = ''
  set exportBaseUrl(url) {
    this.#exportBaseUrl = url ?? ''
  }

  set baseUrl(url) {
    this.#baseUrl = url ?? ''
    this.#scheduleRender()
  }

  #changes = null
  set changes(changes) {
    this.#changes = changes ?? null
  }

  #renderQueued = false
  #scheduleRender() {
    if (this.#renderQueued) return
    this.#renderQueued = true
    queueMicrotask(() => {
      if (!this.#renderQueued) return
      this.#renderQueued = false
      if (this.isConnected && this.#op) this.#render()
    })
  }

  connectedCallback() {
    this.classList.add('block', 'max-w-3xl', '@container')
    if (this.#op) this.#render()
  }

  syncTryItValues(values) {
    this.#tryItValues = values
    this.#applyTryItValues()
  }

  #applyTryItValues() {
    const values = this.#tryItValues
    if (!values || this.#applying) return
    this.#applying = true
    try {
      this.#applyValues(values)
    } finally {
      this.#applying = false
    }
  }

  #applyValues(values) {
    for (const [name, mark] of Object.entries(this.#authRows)) {
      mark(values.authSchemeName === name)
    }
    for (const [key, field] of Object.entries(this.#paramInputs)) {
      if (field.element.contains(document.activeElement)) continue
      const location = key.slice(0, key.indexOf(':'))
      const name = key.slice(key.indexOf(':') + 1)
      let next
      if (location === 'header') {
        next = values.headers.find((r) => r.name.toLowerCase() === name.toLowerCase())?.value ?? ''
      } else if (location === 'querystring') {
        next = values.queryString ?? ''
      } else {
        next = values[location]?.[name] ?? ''
      }
      field.setValue(next)
    }
    // Before the body fields: switching media type rebuilds them, and values already pushed would
    // be lost.
    if (values.mediaTypeIndex !== undefined) this.#bodyMedia.show?.(values.mediaTypeIndex)
    this.#applyBodyFiles(values)
    this.#applyBodyValues(values)
  }

  #applyBodyFiles(values) {
    for (const [key, editor] of Object.entries(this.#bodyFileEditors)) {
      const path = JSON.parse(key)
      editor.setValue(
        path.length
          ? (values.formFields?.find((f) => f.name === path[0])?.file ?? null)
          : (values.bodyFile ?? null),
      )
    }
  }

  #applyBodyValues(values) {
    let body
    if (values.formFields) {
      body = Object.fromEntries(values.formFields.map((f) => [f.name, f.value]))
    } else if (values.body) {
      const parsed = parseBodyTemplate(values.body)
      if (!parsed) return
      body = parsed.value
    }
    const at = (key) => {
      let value = body
      for (const step of JSON.parse(key)) value = value?.[step]
      return value
    }
    // Variants first: switching one rebuilds `#bodyEditors`.
    for (const [key, picker] of Object.entries(this.#bodyVariants)) picker.setValue(at(key))
    for (const [key, editor] of Object.entries(this.#bodyEditors)) {
      if (editor.element.contains(document.activeElement)) continue
      editor.setValue(at(key))
    }
  }

  #responseSelect = null
  showResponseStatus(status) {
    this.#responseSelect?.(status)
  }

  #recentCalls = []
  #recentSlot = null
  set recentCalls(calls) {
    this.#recentCalls = calls ?? []
    this.#fillRecentSlot()
  }

  onOpenHistory = null

  #fillRecentSlot() {
    if (!this.#recentSlot || !this.#op) return
    const section =
      this.#recentCalls.length && this.onOpenHistory
        ? recentCallsSection(this.#op, this.#recentCalls, this.onOpenHistory)
        : null
    this.#recentSlot.replaceChildren(...(section ? [section] : []))
  }

  #render() {
    this.#renderQueued = false
    const op = this.#op
    this.#paramInputs = {}
    this.#bodyEditors = {}
    this.#bodyFileEditors = {}
    this.#bodyMedia = {}
    this.#authRows = {}
    this.#bodyVariants = {}
    this.#responseSelect = null
    this.#recentSlot = el('div')
    const registry = op.kind === 'webhook' ? null : this.#paramInputs
    const fieldStatus = (key) => this.#changes?.fields?.[key]
    const sections = [
      headerSection(op, this.#baseUrl, {
        exportBaseUrl: this.#exportBaseUrl,
        changeStatus: this.#changes?.status,
      }),
      authSection(this.#security, this.#credentialsResolver, this.#authRows),
      markdownBlock(op.description),
      requestSection(op, registry, fieldStatus, {
        editable: registry !== null,
        fieldStatus,
        bodyEditors: this.#bodyEditors,
        bodyFileEditors: this.#bodyFileEditors,
        bodyVariants: this.#bodyVariants,
        mediaRegistry: registry === null ? null : this.#bodyMedia,
        onEditorsChanged: () => this.#applyTryItValues(),
      }),
      responsesSection(
        op,
        (select) => {
          this.#responseSelect = select
        },
        fieldStatus,
      ),
      callbacksSection(op),
      this.#recentSlot,
      operationPager(this.#pager),
    ].filter(Boolean)
    this.replaceChildren(...sections)
    this.#fillRecentSlot()
    this.#applyTryItValues()
    this.#scrollToAnchor()
  }

  #scrollToAnchor() {
    if (!this.isConnected) return
    scrollToAnchor(this, this.#anchor)
  }
}

function authSection(security, credentialsResolver, authRows = {}) {
  if (!security?.schemes?.length) return null
  const statuses = security.schemes.map((scheme) => credentialsResolver?.(scheme) ?? null)
  const rows = security.schemes.map((scheme, index) => {
    const configured = statuses[index]
    const row = el(
      'div',
      'flex flex-wrap items-center gap-2 text-sm py-1',
      el('span', 'badge badge-neutral badge-sm', text(schemeTypeLabel(scheme))),
      scheme.bearerFormat
        ? el('span', 'badge badge-ghost badge-sm', text(scheme.bearerFormat))
        : null,
      scheme.deprecated
        ? el('span', 'badge badge-warning badge-outline badge-sm', text(t('doc.deprecated')))
        : null,
      el('span', 'text-subtle', text(schemeLocation(scheme))),
      ...suggestedVariables(scheme).map((name) =>
        el('code', 'font-mono text-xs bg-base-200 rounded px-1', text(`{{${name}}}`)),
      ),
      configured ? configuredBadge(configured) : null,
    )
    const box = el('div', '', row)
    const active = el('span', 'badge badge-primary badge-soft badge-sm hidden')
    active.dataset.authActive = scheme.name
    active.append(text(t('auth.sent')))
    row.append(active)
    authRows[scheme.name] = (on) => active.classList.toggle('hidden', !on)
    if (scheme.type === 'oauth2' || scheme.type === 'openIdConnect') {
      const key = drivableFlows(scheme).length ? 'auth.oauthFlowNote' : 'auth.oauthNote'
      box.append(el('p', 'text-xs text-faint', text(t(key))))
    }
    for (const note of platformNotes(scheme)) {
      box.append(el('p', 'text-xs text-faint', text(note)))
    }
    const description = markdownInline(scheme.description)
    if (description) box.append(el('div', 'text-xs text-subtle', description))
    return box
  })
  const configured = statuses.find(Boolean) ?? null
  const details = el(
    'details',
    'group collapse collapse-arrow border border-base-300 bg-base-200/40 mb-block',
    el(
      'summary',
      'collapse-title p-4 pe-10 min-h-0 flex flex-wrap items-center gap-2',
      el('h2', 'text-label uppercase text-subtle', text(t('auth.title'))),
      security.optional ? el('span', 'badge badge-ghost badge-sm', text(t('auth.optional'))) : null,
      configured ? configuredBadge(configured, 'group-open:hidden') : null,
    ),
    el('div', 'collapse-content p-4 pt-0 flex flex-col', ...rows),
  )
  details.open = !configured
  return details
}

function configuredBadge(configured, extra = '') {
  return el(
    'span',
    `badge badge-success badge-soft badge-sm gap-1.5 min-w-0 max-w-full ${extra}`.trim(),
    el('span', 'status status-success shrink-0'),
    el('span', 'truncate', text(t('auth.configured', { env: configured.envName }))),
  )
}

function headerSection(op, baseUrl, { exportBaseUrl = '', changeStatus = null }) {
  const isWebhook = op.kind === 'webhook'
  const base = isWebhook ? '' : String(effectiveBaseUrl(op, baseUrl)).replace(/\/+$/, '')
  const heading = op.summary || (isWebhook ? op.name : op.path)
  const lockup = el(
    'div',
    `group inline-flex items-center gap-2 min-w-0 max-w-full rounded-field border border-base-300 bg-base-200/60 py-1.5 ${isWebhook ? 'px-2' : 'ps-2 pe-1'}`,
    el('span', methodBadgeClass(op.method, ''), text(op.method)),
    el(
      'code',
      'text-sm font-mono flex items-baseline min-w-0 max-w-full',
      base ? el('span', 'text-faint truncate shrink-[9999] min-w-10', text(base)) : null,
      el('span', 'font-semibold break-all min-w-0', text(isWebhook ? op.name : op.path)),
    ),
    isWebhook ? null : hoverCopyButton(() => `${base}${op.path}`),
  )
  const header = el(
    'header',
    'mb-block',
    el(
      'div',
      'flex max-sm:flex-col max-sm:items-end items-start justify-between gap-3',
      el('h1', 'font-display text-display max-sm:self-start', text(heading)),
      copyPageMenu({
        markdown: () =>
          toEndpointMarkdown(op, {
            baseUrl: isWebhook
              ? ''
              : String(effectiveBaseUrl(op, exportBaseUrl || baseUrl)).replace(/\/+$/, ''),
          }),
        title: heading,
        filename: `${op.id}.md`,
        promptKey: 'doc.llmPrompt',
      }),
    ),
    el(
      'div',
      'flex flex-wrap items-center gap-2 mt-3',
      lockup,
      isWebhook ? el('span', 'badge badge-info badge-outline', text(t('doc.webhook'))) : null,
      op.deprecated
        ? el('span', 'badge badge-warning badge-outline', text(t('doc.deprecated')))
        : null,
      ...labelBadges(op),
      changeBadge(changeStatus),
    ),
  )
  if (isWebhook) header.append(el('p', 'text-sm text-subtle mt-3', text(t('doc.webhookNote'))))
  const externalDocs = externalDocsLink(op.externalDocs, 'link link-primary text-sm gap-1')
  if (externalDocs) header.append(el('div', 'mt-3', externalDocs))
  return header
}

const LABEL_BADGE_CLASS = {
  badge: 'badge badge-ghost badge-outline',
  audience: 'badge badge-accent badge-outline',
}

function labelBadges(op) {
  return (op.labels ?? []).map((label) => {
    const badge = el(
      'span',
      LABEL_BADGE_CLASS[label.kind] ?? 'badge badge-ghost badge-outline',
      text(label.summary ?? label.name),
    )
    // ARIA forbids `aria-label` on a bare `<span>`: the role is what allows it.
    badge.setAttribute('role', 'img')
    badge.setAttribute('aria-label', t('doc.tagLabel', { label: label.summary ?? label.name }))
    const description = tooltipText(label.description)
    if (description) badge.title = description
    return badge
  })
}

function anchorButton(op, anchorId) {
  const btn = el(
    'button',
    'btn btn-ghost btn-xs px-1 -ms-1.5 text-base-content/40 hover:text-base-content! focus-visible:text-base-content [@media(hover:hover)]:absolute [@media(hover:hover)]:end-full [@media(hover:hover)]:ms-0 [@media(hover:hover)]:me-2 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:text-base-content/60 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity',
  )
  btn.type = 'button'
  btn.innerHTML = ANCHOR_SVG
  btn.title = t('doc.copyLink')
  btn.setAttribute('aria-label', t('doc.copyLink'))
  const confirm = confirmed((done) => {
    btn.innerHTML = done ? CHECK_SVG : ANCHOR_SVG
    btn.classList.toggle('text-success', done)
    btn.classList.toggle('opacity-100!', done)
  })
  btn.addEventListener('click', async () => {
    const url = new URL(window.location.href)
    url.hash = opHash(op.id, anchorId)
    if (await writeClipboard(url.href)) confirm()
  })
  return btn
}

function docSection(op, anchorId, title, titleExtras, ...children) {
  const section = el(
    'section',
    'mt-section pt-block border-t border-base-300/70',
    el(
      'div',
      'group relative flex items-center gap-2 mb-row',
      anchorButton(op, anchorId),
      el('h2', 'font-display text-heading', text(title)),
      ...titleExtras,
    ),
    ...children,
  )
  section.id = anchorId
  return section
}

function requestSection(op, inputRegistry, fieldStatus, bodyOptions) {
  const params = PARAM_LOCATIONS.flatMap((location) =>
    op.parameters.filter((p) => p.in === location),
  )
  const tint = methodTint(op.method)
  const body = requestBodyPart(op, bodyOptions, !params.length, tint)
  if (!params.length && !body) return null
  const sheet = el('div', `border rounded-box ${tint.border}`)
  if (params.length) {
    const part = el(
      'div',
      '',
      partBar(tint, true, el('h3', '', text(t('doc.params')))),
      el(
        'ul',
        'px-4',
        ...params.map((param) =>
          parameterRow(param, inputRegistry, fieldStatus(paramFieldKey(param))),
        ),
      ),
    )
    part.id = 'params'
    sheet.append(part)
  }
  if (body) sheet.append(body)
  return docSection(
    op,
    'request',
    t('doc.request'),
    [el('span', methodBadgeClass(op.method, 'badge-sm'), text(op.method))],
    sheet,
  )
}

function partBar(tint, first, ...children) {
  return el(
    'div',
    `flex flex-wrap items-center gap-2 px-4 py-2 text-sm text-subtle ${tint.bar} ${tint.border} ${first ? 'rounded-t-box border-b' : 'border-y'}`,
    ...children,
  )
}

function parameterRow(param, inputRegistry, changeStatus) {
  const schema = param.schema
  const head = rowHead(
    fieldName(param.name),
    param.required ? requiredMark() : null,
    fieldType(schema),
    el('span', 'badge badge-ghost badge-xs', text(t(`doc.in.${param.in}`))),
    param.deprecated ? deprecatedMark() : null,
    param.allowReserved
      ? el('span', 'badge badge-ghost badge-xs', text(t('doc.allowReserved')))
      : null,
    param.allowEmptyValue
      ? el('span', 'badge badge-ghost badge-xs', text(t('doc.allowEmptyValue')))
      : null,
    changeBadge(changeStatus),
  )
  const info = el('div', 'min-w-0', head)
  const description = markdownInline(param.description)
  if (description) info.append(el('div', 'text-sm text-subtle mt-0.5', description))
  if (param.in === 'cookie') info.append(cookieNote())
  let field = null
  if (inputRegistry) {
    field = paramField(
      schema,
      t('doc.tryItField', { name: param.name }),
      () => {
        field.element.dispatchEvent(
          new CustomEvent('tryit-edit', {
            bubbles: true,
            detail: {
              kind: 'param',
              location: param.in,
              name: param.name,
              value: field.getValue(),
            },
          }),
        )
      },
      {
        structured:
          param.in !== 'header' &&
          param.in !== 'querystring' &&
          (isMultiValue(param) || isObjectValue(param)),
        param,
      },
    )
  }
  const chips = chipsLine(schema, {
    onEnumPick:
      field && !field.multi
        ? (value) => {
            field.element.value = String(value)
            field.element.dispatchEvent(
              new Event(field.element.tagName === 'SELECT' ? 'change' : 'input'),
            )
          }
        : undefined,
  })
  if (chips) info.append(chips)
  const shownExample = displayableExample(param.examples)
  if (shownExample && field && field.element.tagName !== 'INPUT') {
    info.append(
      el(
        'div',
        'mt-1 text-xs text-subtle font-mono',
        text(`${t('doc.example')}: ${JSON.stringify(shownExample.value)}`),
      ),
    )
  }
  let value = null
  const below = []
  if (field) {
    inputRegistry[`${param.in}:${param.name}`] = field
    if (param.in === 'header') {
      field.setValue(readHeaderMemory()[param.name.toLowerCase()]?.value ?? '')
    }
    const example = shownExample?.value
    if (field.element.tagName === 'INPUT' && example !== undefined) {
      field.element.placeholder = typeof example === 'string' ? example : JSON.stringify(example)
    }
    if (field.multi && schema?.kind === 'object') {
      field.element.classList.add('mt-2')
      below.push(field.element)
    } else {
      value = field.element
    }
  } else if (shownExample) {
    value = exampleCell(schema, shownExample.value)
  }
  return fieldRow('api-param-row py-row api-row', info, value, below, 'li')
}

function cookieNote() {
  const button = el('button', 'btn btn-ghost btn-xs btn-circle size-5 min-h-0 text-faint')
  button.type = 'button'
  button.innerHTML = INFO_SVG
  button.setAttribute('aria-label', t('tryit.cookieParamNote'))
  const tip = el('span', 'tooltip tooltip-bottom', button)
  tip.dataset.tip = t('tryit.cookieParamNote')
  return el(
    'div',
    'flex items-center gap-1 text-xs text-faint mt-1',
    text(t('doc.cookieParamShort')),
    tip,
  )
}

function requestBodyPart(
  op,
  {
    editable = true,
    fieldStatus = () => undefined,
    bodyEditors = null,
    bodyFileEditors = null,
    bodyVariants = null,
    mediaRegistry = null,
    onEditorsChanged = null,
  } = {},
  first = false,
  tint = methodTint(op.method),
) {
  const body = op.requestBody
  if (!body) return null
  const picker = el('div', 'ms-auto')
  const content = el('div', 'px-4 pt-2 pb-3')
  const description = markdownInline(body.description)
  if (description) content.append(el('p', 'text-sm mb-2', description))
  content.append(
    mediaTypeBlock(body.contents, {
      editable,
      bodyEditors,
      bodyFileEditors,
      bodyVariants,
      mediaRegistry,
      onEditorsChanged,
      picker,
      propStatus: (mediaType, name) => fieldStatus(bodyPropKey(mediaType, name)),
    }),
  )
  const part = el(
    'div',
    '',
    partBar(
      tint,
      first,
      el('h3', '', text(t('doc.body'))),
      body.required ? requiredMark() : null,
      picker,
    ),
    content,
  )
  part.id = 'body'
  return part
}

function mediaTypeBlock(
  contents,
  {
    editable = false,
    propStatus = null,
    bodyEditors = null,
    bodyFileEditors = null,
    bodyVariants = null,
    mediaRegistry = null,
    onEditorsChanged = null,
    picker = null,
  } = {},
) {
  const box = el('div')
  if (!contents.length) return box
  const content = el('div')
  const renderContent = (mt) => {
    const kind = bodyKind(mt)
    const xml = isXmlMedia(mt.mediaType)
    const options =
      editable && (kind === 'json' || isFieldsKind(kind))
        ? {
            xml,
            editable: true,
            editors: bodyEditors,
            variantPickers: bodyVariants,
            onEditorsChanged,
            ...(kind === 'multipart' ? { fileEditors: bodyFileEditors } : {}),
          }
        : { xml, values: { at: displayableExample(mt.examples)?.value } }
    // Emptied, not replaced: the component holds these same objects.
    if (bodyEditors) for (const key of Object.keys(bodyEditors)) delete bodyEditors[key]
    if (bodyFileEditors) for (const key of Object.keys(bodyFileEditors)) delete bodyFileEditors[key]
    if (bodyVariants) for (const key of Object.keys(bodyVariants)) delete bodyVariants[key]
    if (propStatus) options.changes = (name) => propStatus(mt.mediaType, name)
    content.replaceChildren()
    if (mt.itemSchema) {
      content.append(
        el('div', 'text-label uppercase text-subtle mb-1', text(t('doc.streamItem'))),
        schemaTree(mt.itemSchema, 0, {
          xml,
          ...(options.editable ? {} : { values: { at: undefined } }),
          ...(options.changes ? { changes: options.changes } : {}),
        }),
      )
    }
    if (!mt.itemSchema || mt.schema?.kind !== 'any')
      content.append(schemaTree(mt.schema, 0, options))
    if (editable && kind === 'binary' && bodyFileEditors) {
      content.append(fileEditor([], bodyFileEditors).element)
    }
    const encoding = encodingBlock(mt)
    if (encoding) content.append(encoding)
    for (const example of mt.examples ?? []) {
      const block = exampleBlock(example)
      if (block) content.append(block)
    }
  }
  let shownIndex = 0
  const show = (index) => {
    if (!contents[index] || index === shownIndex) return
    shownIndex = index
    if (select) select.value = String(index)
    renderContent(contents[index])
  }
  let select = null
  if (contents.length > 1) {
    select = el('select', `select select-sm w-auto font-mono ${picker ? '' : 'mb-2'}`)
    select.setAttribute('aria-label', t('tryit.mediaType'))
    contents.forEach((mt, i) => {
      const option = el('option', '', text(mt.mediaType))
      option.value = String(i)
      select.append(option)
    })
    select.addEventListener('change', () => {
      const index = Number(select.value)
      if (mediaRegistry) {
        select.dispatchEvent(
          new CustomEvent('tryit-edit', {
            bubbles: true,
            detail: { kind: 'body-media-type', index },
          }),
        )
      } else {
        show(index)
      }
    })
    ;(picker ?? box).append(select)
  } else {
    ;(picker ?? box).append(
      el(
        'div',
        `text-xs font-mono text-faint ${picker ? '' : 'mb-2'}`,
        text(contents[0].mediaType),
      ),
    )
  }
  box.append(content)
  renderContent(contents[0])
  if (mediaRegistry) mediaRegistry.show = show
  return box
}

function encodingBlock(mt) {
  const rows = [
    ...(mt.encodings ?? []).map((e) => [el('code', 'font-mono', text(e.property)), e]),
    ...(mt.prefixEncoding ?? []).map((e, i) => [el('code', 'font-mono', text(`[${i}]`)), e]),
    ...(mt.itemEncoding ? [[el('code', 'font-mono', text('[…]')), mt.itemEncoding]] : []),
  ]
  if (!rows.length) return null
  return el(
    'div',
    'mt-2',
    el('div', 'text-label uppercase text-subtle mb-1', text(t('doc.encoding'))),
    el(
      'ul',
      'text-xs flex flex-col gap-1',
      ...rows.map(([label, encoding]) =>
        el('li', 'flex flex-wrap items-center gap-2', label, ...encodingChips(encoding)),
      ),
    ),
  )
}

function encodingChips(encoding) {
  const chip = (label) => el('span', 'badge badge-ghost badge-xs', text(label))
  return [
    encoding.contentType ? chip(encoding.contentType) : null,
    chip(`${encoding.style}${encoding.explode ? ' · explode' : ''}`),
    encoding.allowReserved ? chip(t('doc.allowReserved')) : null,
    ...(encoding.headers ?? []).map((h) =>
      chip(h.value === undefined ? h.name : `${h.name}: ${h.value}`),
    ),
  ].filter(Boolean)
}

function exampleBlock(example) {
  const shown = exampleText(example)
  const url = isExternalExample(example) ? example.value : null
  if (!shown && !url) return null
  const label = example.name
    ? `${t('doc.example')} — ${example.name}${example.summary ? ` (${example.summary})` : ''}`
    : t('doc.example')
  const heading = el('div', 'text-xs font-semibold text-subtle mb-1', text(label))
  if (!shown) {
    return el(
      'div',
      'mt-2',
      heading,
      el(
        'p',
        'text-xs text-subtle',
        text(`${t('doc.exampleExternal')} `),
        externalLink('link link-hover font-mono break-all', url, text(url)),
      ),
    )
  }
  const code = el('code', shown.json ? 'language-json' : '', text(shown.text))
  const block = el(
    'div',
    'mt-2',
    heading,
    scrollBlock(
      el('pre', 'bg-base-200 rounded-box p-3 text-xs overflow-x-auto', code),
      t('a11y.scrollable.code'),
    ),
  )
  if (shown.json) highlightCode(block)
  return block
}

function linkRow(link) {
  const head = el(
    'div',
    'flex flex-wrap items-center gap-2',
    el('code', 'font-mono font-semibold text-sm', text(link.name)),
  )
  if (link.targetId) {
    const target = el('a', 'link link-primary text-xs', text(t('doc.linkTarget')))
    target.href = opHash(link.targetId)
    head.append(target)
  } else {
    const declared = link.operationId ?? link.operationRef
    if (declared) head.append(el('code', 'font-mono text-xs text-faint', text(declared)))
  }
  const row = el('div', 'py-1.5 api-row', head)
  const description = markdownInline(link.description)
  if (description) row.append(el('div', 'text-sm text-subtle mt-0.5', description))

  const expressions = [
    ...(link.parameters ?? []).map((p) => [p.name, p.expression]),
    ...(link.requestBody !== undefined ? [[t('doc.requestBody'), link.requestBody]] : []),
    ...(link.server ? [[t('doc.linkServer'), serverAddress(link.server)]] : []),
  ]
  if (expressions.length) {
    row.append(
      el(
        'div',
        'flex flex-wrap gap-1 mt-1',
        ...expressions.map(([name, value]) =>
          el('span', 'badge badge-ghost badge-sm font-mono', text(`${name} = ${value}`)),
        ),
      ),
    )
  }
  return row
}

function responsesSection(op, registerSelect = () => {}, fieldStatus = () => undefined) {
  if (!op.responses.length) return null
  const tablist = el('div', 'tabs tabs-border')
  tablist.setAttribute('role', 'tablist')
  const panel = el('div', 'mt-3')
  const block = el('div', 'bg-base-200 rounded-box px-4 pt-2 pb-4', tablist, panel)
  const section = docSection(op, 'responses', t('doc.response'), [], block)

  const renderResponse = (response) => {
    panel.replaceChildren()
    if (response.summary)
      panel.append(el('p', 'text-sm font-semibold mb-1', text(response.summary)))
    const description = markdownInline(response.description)
    if (description) panel.append(el('p', 'text-sm mb-2', description))
    if (response.headers?.length) {
      panel.append(el('h4', 'text-label uppercase text-subtle mt-3 mb-1', text(t('doc.headers'))))
      for (const header of response.headers) {
        const info = el('div', 'min-w-0', rowHead(fieldName(header.name), fieldType(header.schema)))
        const description = markdownInline(header.description)
        if (description) info.append(el('div', 'text-sm text-subtle mt-0.5', description))
        panel.append(fieldRow('py-1.5 api-row', info, exampleCell(header.schema)))
      }
    }
    if (response.links?.length) {
      panel.append(el('h4', 'text-label uppercase text-subtle mt-3 mb-1', text(t('doc.links'))))
      for (const link of response.links) panel.append(linkRow(link))
    }
    if (response.contents.length) {
      panel.append(
        el(
          'div',
          'mt-2',
          mediaTypeBlock(response.contents, {
            propStatus: (mediaType, name) =>
              fieldStatus(responsePropKey(response.status, mediaType, name)),
          }),
        ),
      )
    }
  }

  const indexByStatus = new Map()
  const tabs = op.responses.map((response, i) => {
    const tab = el(
      'button',
      `tab font-mono gap-1.5 ${statusColorClass(response.status)}`,
      text(response.status),
      changeDot(fieldStatus(responseFieldKey(response.status))),
    )
    tab.type = 'button'
    indexByStatus.set(String(response.status), i)
    tablist.append(tab)
    return tab
  })

  const show = (index) => {
    for (const sibling of tabs) sibling.classList.remove('tab-active')
    tabs[index].classList.add('tab-active')
    activate(index)
    renderResponse(op.responses[index])
  }
  const select = (status, { emit = false } = {}) => {
    const index = indexByStatus.get(String(status))
    if (index === undefined) return
    show(index)
    if (emit) {
      section.dispatchEvent(
        new CustomEvent('tryit-response-status', {
          bubbles: true,
          detail: { status: String(status) },
        }),
      )
    }
  }
  const activate = wireTablist(tablist, tabs, (index) =>
    select(op.responses[index].status, { emit: true }),
  )
  linkTabPanel(tabs, panel)
  registerSelect(select)

  show(0)
  return section
}

function callbacksSection(op) {
  if (!op.callbacks?.length) return null
  const section = docSection(op, 'callbacks', t('doc.callbacks'), [])
  section.append(el('p', 'text-sm text-subtle mb-2', text(t('doc.callbackNote'))))
  for (const callback of op.callbacks) {
    const body = el(
      'div',
      'card-body p-4 gap-2',
      el('h3', 'text-base font-bold font-mono', text(callback.name)),
    )
    for (const { expression, operations } of callback.expressions) {
      for (const cbOp of operations) {
        body.append(
          el(
            'div',
            'flex flex-wrap items-center gap-2',
            el('span', methodBadgeClass(cbOp.method, 'badge-sm'), text(cbOp.method)),
            el('code', 'text-sm font-mono break-all', text(expression)),
            cbOp.summary ? el('span', 'text-sm text-subtle', text(cbOp.summary)) : null,
          ),
        )
        const description = markdownInline(cbOp.description)
        if (description) body.append(el('div', 'text-sm', description))
        if (cbOp.requestBody?.contents?.length) {
          body.append(
            el('h4', 'text-sm font-semibold mt-1', text(t('doc.requestBody'))),
            mediaTypeBlock(cbOp.requestBody.contents),
          )
        }
        if (cbOp.responses.length) {
          body.append(el('h4', 'text-sm font-semibold mt-1', text(t('doc.callbackResponses'))))
          for (const response of cbOp.responses) {
            body.append(
              el(
                'div',
                'flex flex-wrap items-center gap-2 text-sm py-0.5',
                el(
                  'code',
                  `font-mono text-xs font-bold ${statusColorClass(response.status)}`,
                  text(response.status),
                ),
                response.description
                  ? el('span', 'text-subtle', markdownInline(response.description))
                  : null,
              ),
            )
          }
        }
      }
    }
    section.append(el('div', 'card card-border border-base-300 bg-base-200/30 mt-3', body))
  }
  return section
}

const PAGER_LABELS = { prev: 'doc.prevOp', next: 'doc.nextOp', section: 'doc.pager' }

function recentCallsSection(op, calls, onOpenHistory) {
  const open = el('button', 'btn btn-ghost btn-xs', text(t('doc.recentOpen')))
  open.type = 'button'
  open.dataset.openHistory = ''
  open.addEventListener('click', () => onOpenHistory(op.id))
  const section = docSection(op, 'recent', t('doc.recent'), [])
  section.append(
    el('p', 'text-sm text-subtle mb-row', text(t('doc.recentNote'))),
    el(
      'ul',
      'text-sm',
      ...calls.map((call) =>
        el(
          'li',
          'flex flex-wrap items-baseline gap-x-3 py-1.5 api-row',
          el(
            'span',
            'font-mono text-xs text-subtle tabular-nums',
            text(new Date(call.timestamp).toLocaleString()),
          ),
          el(
            'span',
            `font-mono font-semibold ${statusColorClass(call.response?.status)}`,
            text(call.response?.status ? String(call.response.status) : t('doc.recentFailed')),
          ),
          call.durationMs != null
            ? el('span', 'text-xs text-faint tabular-nums', text(`${call.durationMs} ms`))
            : null,
          call.envName ? el('span', 'text-xs text-faint truncate', text(call.envName)) : null,
        ),
      ),
    ),
    el('div', 'mt-row', open),
  )
  return section
}

function operationPager(pager) {
  const slot = (op, directionKey) =>
    op && {
      href: opHash(op.id),
      label: op.summary || t(directionKey),
      title: `${op.method.toUpperCase()} ${op.path}`,
    }
  return pagerSection(
    { prev: slot(pager?.prev, PAGER_LABELS.prev), next: slot(pager?.next, PAGER_LABELS.next) },
    PAGER_LABELS,
  )
}

if (!customElements.get('api-endpoint-doc'))
  customElements.define('api-endpoint-doc', ApiEndpointDoc)
