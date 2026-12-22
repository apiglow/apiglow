import { referencedVariables } from '../env/interpolate.js'
import { parseBodyTemplate, stringifyBodyTemplate } from '../env/json-template.js'
import { toCurl } from '../export/curl.js'
import { encodeShareState } from '../export/share.js'
import { stepRequestFromState } from '../scenarios/capture.js'
import { CURL_TARGET, SNIPPET_LANGUAGES } from '../export/snippets.js'
import { t } from '../i18n/index.js'
import {
  applicableSchemes,
  buildAuthInjection,
  credentialsStatus,
  suggestedVariables,
} from '../openapi/auth.js'
import { fileBodyLabel } from '../openapi/body-kind.js'
import { isMultiValue, isObjectValue } from '../openapi/params.js'
import { prefilledValues } from '../openapi/prefill.js'
import { canHaveBody, wireMethod } from '../openapi/methods.js'
import { isForbiddenMethod, isForbiddenRequestHeader } from '../openapi/forbidden.js'
import {
  buildRequest,
  effectiveBaseUrl,
  extractPathValues,
  extractQueryValues,
} from '../openapi/request-builder.js'
import { applyResult, historyEntry, send } from '../openapi/send.js'
import { opShareHash } from '../router.js'
import { rememberHeader } from '../storage/header-memory.js'
import { readPref, writePref } from '../storage/prefs.js'
import { announce } from './a11y.js'
import { platformNotes, schemeLocation, schemeTypeLabel } from './auth-labels.js'
import { hoverCopyButton } from './copy-button.js'
import { credentialsForm } from './credentials-form.js'
import { el, icon, text } from './dom.js'
import { envForWrite } from './env-write.js'
import { oauthBlock } from './oauth-block.js'
import { exportBar } from './export-bar.js'
import { highlightSource } from './markdown.js'
import { methodBadgeClass } from './method-colors.js'
import { captureButton } from './scenario-capture.js'
import { leafField, paramField } from './schema-editors.js'
import { createSendMeter } from './send-meter.js'
import { SEND_SVG } from './icons.js'
import { acceptAttribute, bodyStateFor, buildHeaderRows } from './try-it/body-state.js'
import { createResponseView } from './try-it/response-view.js'
import { alertBox, copyIconButton, labeledBlock, proxyToggle } from './try-it/view-bits.js'

const SNIPPET_TARGETS = [
  ['curl', CURL_TARGET.mark],
  ...Object.entries(SNIPPET_LANGUAGES).map(([key, { mark }]) => [key, mark]),
]

const TILE_CLASS = {
  on: 'btn btn-xs font-mono btn-primary btn-soft',
  off: 'btn btn-xs font-mono btn-ghost border border-base-300 text-subtle font-normal',
}

// Rendered once per operation: rendering again from an input handler loses the focus of the
// field being typed in.
class ApiTryItPanel extends HTMLElement {
  #op = null
  #model = null
  #envStore = null
  #vars = null
  #history = null
  #proxyUrl = null
  #requestCredentials = 'same-origin'
  #fallbackBaseUrl = ''
  #onManageEnv = null
  #oauthClientIds = {}
  #notify = null
  #onOpenHistory = null
  #capture = null
  #runVariables = {}
  #entryDecorator = null
  #state = null
  #ui = {}
  #writingCredential = false
  #responseView = createResponseView({
    host: this,
    op: () => this.#op,
    history: () => this.#history,
    envStore: () => this.#envStore,
    proxyUrl: () => this.#proxyUrl,
    proxyOn: () => this.#state.proxyOn,
    container: () => this.#ui.response,
    onOpenHistory: () => this.#onOpenHistory,
    snapshotDraft: () => this.snapshotDraft(),
    loadEntry: (entry) => this.loadEntry(entry),
    restoreDraft: (draft) => this.restoreDraft(draft),
    sendStored: (built) => this.#dispatch(built),
  })
  #snippetLang = readPref('snippetLang', 'curl')

  set capture(capture) {
    this.#capture = capture ?? null
  }

  set scenarioOwned(owned) {
    this.#scenarioOwned = !!owned
    this.#applyScenarioOwned()
  }

  #scenarioOwned = false

  #applyScenarioOwned() {
    for (const details of this.querySelectorAll('[data-scenario-capture]')) {
      if (this.#scenarioOwned) details.open = false
      details.classList.toggle('hidden', this.#scenarioOwned)
    }
  }

  set runVariables(variables) {
    this.#runVariables = variables ?? {}
    if (this.#state && this.isConnected) this.#refresh()
  }

  get runVariables() {
    return this.#runVariables
  }

  set entryDecorator(decorate) {
    this.#entryDecorator = decorate ?? null
  }

  snapshotDraft() {
    const s = this.#state
    if (!s || !this.#op) return null
    return {
      opId: this.#op.id,
      pathValues: { ...s.pathValues },
      queryValues: { ...s.queryValues },
      queryString: s.queryString,
      headerRows: s.headerRows.map((row) => ({ ...row })),
      body: s.body,
      mediaTypeIndex: s.mediaTypeIndex,
    }
  }

  restoreDraft(draft) {
    if (!draft || !this.#state || draft.opId !== this.#op?.id) return false
    const { opId, ...values } = draft
    Object.assign(this.#state, values)
    this.#render()
    return true
  }

  set context({
    model,
    envStore,
    variables,
    history,
    proxyUrl,
    requestCredentials,
    fallbackBaseUrl,
    onManageEnv,
    oauthClientIds,
    notify,
    onOpenHistory,
  }) {
    this.#model = model
    this.#envStore = envStore
    this.#vars = variables
    this.#history = history
    this.#proxyUrl = proxyUrl ?? null
    this.#requestCredentials = requestCredentials ?? 'same-origin'
    this.#fallbackBaseUrl = fallbackBaseUrl ?? ''
    this.#onManageEnv = onManageEnv ?? null
    this.#oauthClientIds = oauthClientIds ?? {}
    this.#notify = notify ?? null
    this.#onOpenHistory = onOpenHistory ?? null
    variables.addEventListener('change', (event) => {
      if (event.detail.origin === 'host') {
        if (!this.#state || !this.isConnected) return
        this.#ui.renderAuth?.()
        this.#refresh()
        return
      }
      if (this.#writingCredential) return
      if (this.#op && this.isConnected) this.#resetFromOp()
    })
    history?.addEventListener('change', () => this.#responseView.refreshRuns())
  }

  get operationId() {
    return this.#op?.id ?? null
  }

  connectedCallback() {
    this.classList.add('block')
    if (this.#op && this.#model) this.#resetFromOp()
  }

  loadEntry(entry) {
    if (!this.#op || !this.#state) return
    const url = entry.request?.url ?? ''
    this.#state.pathValues = extractPathValues(this.#op.path, url)
    this.#state.queryValues = extractQueryValues(url, this.#op) ?? this.#state.queryValues
    const headers = entry.request?.headers ?? {}
    this.#state.headerRows = (Array.isArray(headers) ? headers : Object.entries(headers)).map(
      ([name, value]) => ({ name, value }),
    )
    this.#loadEntryBody(entry.request)
    this.#render()
  }

  #loadEntryBody(request) {
    if (request?.bodyFile || request?.form) return
    if (request?.body == null) return
    if (this.#state.bodyKind === 'urlencoded') {
      const params = new URLSearchParams(request.body)
      for (const field of this.#state.formFields ?? []) field.value = params.get(field.name) ?? ''
      return
    }
    this.#state.body = request.body
    this.#state.bodySource = 'text'
  }

  shareUrl() {
    const s = this.#state
    const env = this.#envStore.selected()
    const encoded = encodeShareState(
      {
        path: s.pathValues,
        query: s.queryValues,
        headers: s.headerRows,
        body: s.formFields || s.bodySource === 'file' ? null : s.body,
        mediaTypeIndex: s.mediaTypeIndex,
      },
      (env?.variables ?? []).filter((v) => v.sensitive),
    )
    const url = new URL(window.location.href)
    url.hash = opShareHash(this.#op.id, encoded)
    return url.href
  }

  captureRequest() {
    const s = this.#state
    const env = this.#envStore.selected()
    return stepRequestFromState(
      {
        path: s.pathValues,
        query: s.queryValues,
        cookie: s.cookieValues,
        queryString: s.queryString,
        headers: s.headerRows,
        body: s.formFields || s.bodySource === 'file' ? null : s.body,
        mediaTypeIndex: s.mediaTypeIndex,
        formFields: s.formFields?.map((f) => ({
          name: f.name,
          value: f.value,
          fileName: f.file?.name,
        })),
        bodyFileName: s.bodySource === 'file' ? s.bodyFile?.name : undefined,
      },
      (env?.variables ?? []).filter((v) => v.sensitive),
    )
  }

  #pendingRequest = null

  loadRequest({ op = null, request = null, variables = undefined } = {}) {
    if (variables !== undefined) this.#runVariables = variables ?? {}
    if (request) this.#pendingRequest = request
    if (op) this.#op = op
    if (this.#op && this.#model && this.isConnected) this.#resetFromOp()
  }

  #applyPendingRequest() {
    const shared = this.#pendingRequest
    if (!shared) return
    this.#pendingRequest = null
    const s = this.#state
    const contents = this.#op.requestBody?.contents ?? []
    if (contents[shared.mediaTypeIndex]) {
      s.mediaTypeIndex = shared.mediaTypeIndex
      Object.assign(s, bodyStateFor(contents[s.mediaTypeIndex]))
    }
    if (shared.authSchemeName && s.security.schemes.some((x) => x.name === shared.authSchemeName)) {
      s.authSchemeName = shared.authSchemeName
    }
    s.pathValues = { ...s.pathValues, ...shared.path }
    s.queryValues = { ...shared.query }
    if (typeof shared.queryString === 'string') s.queryString = shared.queryString
    if (shared.headers.length) s.headerRows = shared.headers.map((r) => ({ ...r }))
    if (shared.body != null && !s.formFields) {
      s.body = shared.body
      s.bodySource = 'text'
    }
    for (const field of s.formFields ?? []) {
      const incoming = shared.formFields?.find((f) => f.name === field.name)
      if (incoming) field.value = incoming.value
    }
  }

  #resetFromOp() {
    const op = this.#op
    const env = this.#envStore.selected()
    const security = applicableSchemes(this.#model, op)
    const contents = op.requestBody?.contents ?? []
    this.#state = {
      security,
      authSchemeName: security.schemes[0]?.name ?? null,
      pathValues: prefilledValues(op, 'path'),
      queryValues: prefilledValues(op, 'query'),
      cookieValues: prefilledValues(op, 'cookie'),
      emptyValues: [],
      queryString: '',
      headerRows: buildHeaderRows(env, op),
      mediaTypeIndex: 0,
      ...bodyStateFor(contents[0]),
      proxyOn: false,
      sending: false,
      lastEntry: null,
    }
    this.#applyPendingRequest()
    this.#responseView.resetForOp()
    this.#render()
    this.#responseView.refreshRuns()
  }

  #variables(env = this.#envStore.selected()) {
    return this.#vars.for(env, this.#runVariables)
  }

  #scheme() {
    return this.#state.security.schemes.find((s) => s.name === this.#state.authSchemeName) ?? null
  }

  #build() {
    const op = this.#op
    const state = this.#state
    const env = this.#envStore.selected()
    const variables = this.#variables(env)
    const scheme = this.#scheme()
    const content = op.requestBody?.contents?.[state.mediaTypeIndex]
    return buildRequest({
      op,
      baseUrl: env?.baseUrl || this.#fallbackBaseUrl,
      pathValues: state.pathValues,
      queryValues: state.queryValues,
      cookieValues: state.cookieValues,
      emptyValues: state.emptyValues,
      queryString: state.queryString,
      headerRows: state.headerRows,
      body: state.bodySource === 'file' ? '' : state.body,
      formFields:
        state.formFields?.map((f) => ({ name: f.name, value: f.value, fileName: f.file?.name })) ??
        null,
      file: state.bodySource === 'file' && state.bodyFile ? state.bodyFile : null,
      mediaType: content?.mediaType ?? null,
      bodySchema: content?.schema ?? null,
      encodings: content?.encodings ?? null,
      authInjection: scheme ? buildAuthInjection(scheme, variables) : null,
      variables,
    })
  }

  currentValues() {
    const s = this.#state
    if (!s) return { path: {}, query: {}, cookie: {}, queryString: '', headers: [] }
    return {
      path: { ...s.pathValues },
      query: { ...s.queryValues },
      cookie: { ...s.cookieValues },
      queryString: s.queryString,
      headers: s.headerRows.map((r) => ({ ...r })),
      body: s.formFields || s.bodySource === 'file' ? null : s.body,
      formFields:
        s.formFields?.map((f) => ({ name: f.name, value: f.value, file: f.file })) ?? null,
      bodyFile: s.bodySource === 'file' ? s.bodyFile : null,
      mediaTypeIndex: s.mediaTypeIndex,
      authSchemeName: s.authSchemeName,
    }
  }

  applyDocEdit({ kind, location, name, path, value, file, index }) {
    if (!this.#state) return
    if (kind === 'body-media-type') {
      this.#setMediaType(index)
      return
    }
    if (kind === 'body-file') {
      this.#setBodyFile(name ?? null, file ?? null)
      return
    }
    if (kind === 'body') {
      const target = path ?? [name]
      const field = this.#state.formFields?.find((f) => f.name === target[0])
      if (field) {
        field.value = value == null ? '' : String(value)
        if (field.input) field.input.value = field.value
        this.#refresh()
        return
      }
      this.#setBodyPath(target, value)
      return
    }
    if (location === 'header') {
      this.#setHeader(name, value ?? '')
      return
    }
    if (location === 'querystring') {
      this.#state.queryString = value ?? ''
      this.#ui.paramInputs?.[`querystring:${name}`]?.setValue(this.#state.queryString)
      this.#refresh()
      return
    }
    const bucket =
      location === 'path'
        ? this.#state.pathValues
        : location === 'cookie'
          ? this.#state.cookieValues
          : this.#state.queryValues
    bucket[name] = value ?? ''
    this.#ui.paramInputs?.[`${location}:${name}`]?.setValue(bucket[name])
    this.#refresh()
  }

  #setBodyFile(name, file) {
    if (name === null) {
      // A doc block still on the previous media type can land here: with a body made of parts,
      // the file would be dropped silently.
      if (this.#state.bodyKind !== 'binary') return
      const wasText = this.#state.bodySource !== 'file'
      this.#state.bodyFile = file
      this.#state.bodySource = 'file'
      if (wasText) {
        this.#render()
        return
      }
      this.#ui.syncBodyFileChip?.()
    } else {
      const field = this.#state.formFields?.find((f) => f.name === name)
      if (!field?.binary) return
      field.file = file
      field.syncFile?.()
    }
    this.#refresh()
  }

  #setMediaType(index) {
    const contents = this.#op.requestBody?.contents ?? []
    if (!contents[index] || index === this.#state.mediaTypeIndex) return
    this.#state.mediaTypeIndex = index
    Object.assign(this.#state, bodyStateFor(contents[index]))
    this.#render()
  }

  #setHeader(name, value) {
    const row = this.#state.headerRows.find((r) => r.name.toLowerCase() === name.toLowerCase())
    if (row) row.value = value
    else this.#state.headerRows.push({ name, value })
    rememberHeader(name, value)
    this.#ui.renderHeaderRows?.()
    this.#refresh()
  }

  #setBodyPath(path, value) {
    if (!path.length) {
      this.#setBodyValue(value === undefined ? '' : JSON.stringify(value, null, 2))
      this.#refresh()
      return
    }
    const parsed = parseBodyTemplate(this.#state.body)
    if (!parsed && this.#state.body.trim()) return
    const obj = parsed?.value ?? {}
    if (typeof obj !== 'object' || obj === null || Array.isArray(obj)) return
    let node = obj
    for (const key of path.slice(0, -1)) {
      if (typeof node[key] !== 'object' || node[key] === null || Array.isArray(node[key])) {
        if (value === undefined) return
        node[key] = {}
      }
      node = node[key]
    }
    const leaf = path[path.length - 1]
    if (value === undefined) delete node[leaf]
    else node[leaf] = value
    this.#setBodyValue(stringifyBodyTemplate(obj, parsed?.bare))
    this.#refresh()
  }

  #render() {
    const op = this.#op
    this.#ui = { paramInputs: {} }
    this.#varInputs = []
    this.#responseView.forgetLastRendered()

    const base = String(
      effectiveBaseUrl(op, this.#envStore.selected()?.baseUrl || this.#fallbackBaseUrl),
    ).replace(/\/+$/, '')
    this.#ui.alerts = el('div', 'flex flex-col gap-2')
    this.#ui.response = el('div', 'api-response-view')

    const sections = [
      el(
        'div',
        'group flex flex-wrap items-center gap-2',
        el('span', methodBadgeClass(op.method, 'badge-sm'), text(op.method)),
        el(
          'span',
          'flex items-center gap-2 min-w-0 grow',
          el(
            'code',
            'text-xs font-mono min-w-0 grow break-all',
            base ? el('span', 'text-faint', text(base)) : null,
            el('span', 'font-semibold', text(op.path)),
          ),
          hoverCopyButton(() => this.#build().url),
        ),
        this.#captureButton(),
      ),
      this.#languageRow(),
      this.#authSection(),
      this.#paramsSection('path', t('tryit.pathParams')),
      this.#paramsSection('query', t('tryit.queryParams')),
      this.#paramsSection('querystring', t('tryit.queryString')),
      this.#headersSection(),
      this.#paramsSection('cookie', t('doc.params.cookie')),
      this.#formSection(),
      this.#binarySection(),
      this.#proxySection(),
      this.#curlSection(),
      this.#sendRow(),
      this.#ui.alerts,
      this.#ui.response,
      this.#exportSection(),
    ].filter(Boolean)

    this.replaceChildren(el('div', 'flex flex-col gap-3 text-sm', ...sections))
    this.#applyScenarioOwned()
    this.#refresh()
    this.#responseView.renderExample()
  }

  #authSection() {
    const { security } = this.#state
    if (!security.schemes.length) return null

    const select = el('select', 'select select-sm w-full')
    select.setAttribute('aria-label', t('tryit.auth'))
    if (security.optional) {
      const none = el('option', '', text(t('tryit.authNone')))
      none.value = ''
      select.append(none)
    }
    for (const scheme of security.schemes) {
      const option = el('option', '', text(scheme.name))
      option.value = scheme.name
      option.selected = scheme.name === this.#state.authSchemeName
      select.append(option)
    }

    const detail = el('div', 'flex flex-col gap-1')
    const status = el('span', '')
    const renderStatus = () => {
      const scheme = this.#scheme()
      if (!scheme) {
        status.className = 'badge badge-ghost badge-sm'
        status.replaceChildren(text(t('tryit.authNone')))
        return true
      }
      const rows = credentialsStatus(scheme, this.#variables())
      const ready = rows.length > 0 && rows.every((row) => row.set)
      status.className = `badge ${ready ? 'badge-success' : 'badge-warning'} badge-soft badge-sm gap-1.5 whitespace-nowrap`
      status.replaceChildren(
        el('span', `status ${ready ? 'status-success' : 'status-warning'}`),
        text(t(ready ? 'tryit.authReady' : 'tryit.authIncomplete')),
      )
      return ready
    }
    const renderDetail = () => {
      const scheme = this.#scheme()
      if (!scheme) {
        detail.replaceChildren()
        return
      }
      const location = schemeLocation(scheme)
      detail.replaceChildren(
        el(
          'div',
          'flex flex-wrap items-center gap-2',
          el('span', 'badge badge-neutral badge-sm', text(schemeTypeLabel(scheme))),
          location ? el('span', 'text-xs text-subtle', text(location)) : null,
        ),
        ...platformNotes(scheme).map((note) => el('p', 'text-xs text-subtle', text(note))),
        credentialsForm({
          scheme,
          envStore: this.#envStore,
          variables: this.#vars,
          save: (name, value, options) => {
            this.#writeCredential(name, value, options)
            renderStatus()
          },
        }),
      )
      const oauth = oauthBlock({
        scheme,
        model: this.#model,
        op: this.#op,
        envStore: this.#envStore,
        configClientId: this.#oauthClientIds[scheme.name] ?? null,
        notify: this.#notify,
      })
      if (oauth) detail.append(oauth)
    }
    const envLine = el('div', 'text-[11px] text-faint min-w-0')
    const renderEnvLine = () => {
      const env = this.#envStore.selected()
      const empty = this.#envStore.writable ? 'tryit.credEnvOnWrite' : 'tryit.credNoEnv'
      envLine.replaceChildren(text(env ? t('tryit.credEnv', { name: env.name }) : t(empty)))
    }
    renderEnvLine()
    select.addEventListener('change', () => {
      this.#state.authSchemeName = select.value || null
      renderDetail()
      renderStatus()
      this.#refresh()
    })
    renderDetail()
    this.#ui.renderAuth = () => {
      renderDetail()
      renderStatus()
      renderEnvLine()
    }
    this.#ui.renderEnvLine = renderEnvLine

    const summary = el(
      'summary',
      'collapse-title p-3 pe-10 min-h-0 flex items-center gap-2',
      el('span', 'text-label uppercase text-subtle', text(t('tryit.auth'))),
      status,
    )
    let manage = null
    if (this.#onManageEnv) {
      manage = el('button', 'btn btn-ghost btn-xs shrink-0', text(t('env.manage')))
      manage.type = 'button'
      manage.addEventListener('click', () => this.#onManageEnv())
    }

    const hasChoice = security.schemes.length > 1 || security.optional
    const details = el(
      'details',
      'collapse collapse-arrow border border-base-300 bg-base-200/40',
      summary,
      el(
        'div',
        'collapse-content p-3 pt-0 flex flex-col gap-2',
        hasChoice ? select : null,
        detail,
        el('div', 'flex items-center justify-between gap-2', envLine, manage),
      ),
    )
    details.open = !renderStatus()
    this.#ui.authDetails = details
    return details
  }

  #writeCredential(name, value, options) {
    const created = !this.#envStore.selected()
    this.#writingCredential = true
    try {
      const env = envForWrite(this.#envStore)
      this.#envStore.setVariable(env.id, name, value, options)
    } finally {
      this.#writingCredential = false
    }
    this.#refresh()
    // Only this line, never the fields: `change` fires before focus reaches the next control,
    // which a redraw would replace.
    if (created) this.#ui.renderEnvLine?.()
  }

  #paramsSection(location, title) {
    const params = this.#op.parameters.filter((p) => p.in === location)
    if (!params.length) return null
    const isQueryString = location === 'querystring'
    const bucket =
      location === 'path'
        ? this.#state.pathValues
        : location === 'cookie'
          ? this.#state.cookieValues
          : this.#state.queryValues
    const read = (name) => (isQueryString ? this.#state.queryString : (bucket[name] ?? ''))
    const rows = params.map((param) => {
      const structured = !isQueryString && (isMultiValue(param) || isObjectValue(param))
      const field = paramField(
        param.schema,
        param.name,
        () => {
          if (isQueryString) this.#state.queryString = field.getValue()
          else bucket[param.name] = field.getValue()
          this.#refresh()
        },
        { structured, param },
      )
      field.setValue(read(param.name))
      this.#trackVarField(field)
      this.#ui.paramInputs[`${location}:${param.name}`] = field
      const caption = el(
        'span',
        'flex items-center gap-1 text-xs',
        el('code', 'font-mono font-semibold', text(param.name)),
        param.required ? el('span', 'text-error', text('*')) : null,
        param.allowReserved
          ? el('span', 'badge badge-ghost badge-xs', text(t('doc.allowReserved')))
          : null,
      )
      const row = el(
        field.multi ? 'div' : 'label',
        'api-param flex flex-col gap-1',
        caption,
        field.element,
      )
      if (!param.allowEmptyValue) return row
      return el('div', 'flex flex-col gap-1', row, this.#emptyValueToggle(param))
    })
    return labeledBlock(
      title,
      el(
        'div',
        'flex flex-col gap-2',
        location === 'cookie'
          ? el('p', 'text-xs text-faint', text(t('tryit.cookieParamNote')))
          : null,
        ...rows,
      ),
    )
  }

  #emptyValueToggle(param) {
    const box = el('input', 'checkbox checkbox-xs')
    box.type = 'checkbox'
    box.checked = this.#state.emptyValues.includes(param.name)
    box.addEventListener('change', () => {
      const kept = this.#state.emptyValues.filter((name) => name !== param.name)
      this.#state.emptyValues = box.checked ? [...kept, param.name] : kept
      this.#refresh()
    })
    return el(
      'label',
      'flex items-center gap-2 text-xs text-subtle cursor-pointer',
      box,
      el('span', '', text(t('tryit.sendEmpty'))),
    )
  }

  #headersSection() {
    const rowsBox = el('div', 'flex flex-col gap-1')
    const renderRows = () => {
      rowsBox.replaceChildren(
        ...this.#state.headerRows.map((row, index) => {
          const name = el('input', 'input input-xs font-mono w-36')
          name.type = 'text'
          name.value = row.name
          name.placeholder = t('tryit.headerName')
          name.setAttribute('aria-label', t('tryit.headerName'))
          name.addEventListener('input', () => {
            rememberHeader(row.name, '')
            row.name = name.value
            rememberHeader(row.name, row.value)
            this.#refresh()
          })
          const value = el('input', 'input input-xs font-mono grow')
          value.type = 'text'
          value.setAttribute('aria-label', t('tryit.headerValue'))
          value.value = row.value
          value.addEventListener('input', () => {
            row.value = value.value
            rememberHeader(row.name, row.value)
            this.#refresh()
          })
          this.#trackVarInput(value, () => value.value)
          const remove = el('button', 'btn btn-ghost btn-xs px-1', text('✕'))
          remove.type = 'button'
          remove.addEventListener('click', () => {
            rememberHeader(row.name, '')
            this.#state.headerRows.splice(index, 1)
            renderRows()
            this.#refresh()
          })
          return el('div', 'flex items-center gap-1', name, value, remove)
        }),
      )
    }
    renderRows()
    this.#ui.renderHeaderRows = renderRows
    const add = el(
      'button',
      'btn btn-soft btn-primary btn-xs self-start',
      text(`+ ${t('tryit.addHeader')}`),
    )
    add.type = 'button'
    add.addEventListener('click', () => {
      this.#state.headerRows.push({ name: '', value: '' })
      renderRows()
    })
    this.#ui.authSummary = el('div', 'text-xs font-mono text-faint break-all')
    this.#ui.forbiddenHeadersNote = el('p', 'text-xs text-faint')
    this.#ui.forbiddenHeadersNote.hidden = true
    return labeledBlock(
      t('tryit.headers'),
      el(
        'div',
        'flex flex-col gap-1',
        this.#ui.authSummary,
        rowsBox,
        this.#ui.forbiddenHeadersNote,
        add,
      ),
    )
  }

  #formSection() {
    const fields = this.#state.formFields
    if (!fields?.length) return null
    const rows = fields.map((field) =>
      el(
        'label',
        'flex flex-col gap-1',
        el(
          'span',
          'flex items-center gap-1 text-xs',
          el('code', 'font-mono font-semibold', text(field.name)),
          field.required ? el('span', 'text-error', text('*')) : null,
        ),
        field.binary ? this.#filePartControl(field) : this.#textPartControl(field),
      ),
    )
    return labeledBlock(t('doc.requestBody'), el('div', 'flex flex-col gap-2', ...rows))
  }

  #textPartControl(field) {
    const input = leafField(field.schema, field.name, () => {
      field.value = input.value
      this.#refresh()
    })
    input.value = field.value
    this.#trackVarInput(input, () => input.value)
    field.input = input
    return input
  }

  #filePartControl(field) {
    const input = el('input', 'file-input file-input-sm w-full')
    input.type = 'file'
    const chip = el('span', 'font-mono text-xs text-subtle break-all')
    field.syncFile = () => {
      chip.textContent = field.file ? fileBodyLabel(field.file) : t('tryit.bodyFileNone')
    }
    input.addEventListener('change', () => {
      field.file = input.files[0] ?? null
      field.syncFile()
      this.#refresh()
    })
    field.syncFile()
    return el('div', 'flex flex-col gap-1', input, chip)
  }

  #binarySection() {
    const state = this.#state
    if (state.bodyKind !== 'binary') return null
    const content = this.#op.requestBody?.contents?.[state.mediaTypeIndex]

    const input = el('input', 'file-input file-input-sm w-full')
    input.type = 'file'
    const accept = acceptAttribute(content?.mediaType)
    if (accept) input.accept = accept
    input.setAttribute('aria-label', t('tryit.bodyFilePick'))

    const chip = el('span', 'font-mono text-xs text-subtle break-all min-w-0 grow')
    const clear = el('button', 'btn btn-ghost btn-xs shrink-0', text(t('tryit.bodyFileClear')))
    clear.type = 'button'
    const syncChip = () => {
      chip.textContent = state.bodyFile ? fileBodyLabel(state.bodyFile) : t('tryit.bodyFileNone')
      clear.classList.toggle('hidden', !state.bodyFile)
    }
    input.addEventListener('change', () => {
      state.bodyFile = input.files[0] ?? null
      syncChip()
      this.#refresh()
    })
    clear.addEventListener('click', () => {
      state.bodyFile = null
      input.value = ''
      syncChip()
      this.#refresh()
    })
    syncChip()
    this.#ui.bodyFileInput = input
    this.#ui.syncBodyFileChip = syncChip

    const filePane = el(
      'div',
      'flex flex-col gap-1',
      input,
      el('div', 'flex items-center gap-2', chip, clear),
    )
    return labeledBlock(
      t('doc.requestBody'),
      el(
        'div',
        'flex flex-col gap-2',
        this.#binarySourceToggle(),
        state.bodySource === 'file'
          ? filePane
          : el('div', 'text-xs text-faint', text(t('tryit.bodyTextHint'))),
      ),
    )
  }

  #binarySourceToggle() {
    const group = el('div', 'join')
    group.setAttribute('role', 'group')
    group.setAttribute('aria-label', t('tryit.bodySource'))
    for (const source of ['file', 'text']) {
      const active = this.#state.bodySource === source
      const label = source === 'file' ? t('tryit.bodySourceFile') : t('tryit.bodySourceText')
      const btn = el('button', `btn btn-xs join-item ${active ? 'btn-active' : ''}`, text(label))
      btn.type = 'button'
      btn.setAttribute('aria-pressed', String(active))
      btn.addEventListener('click', () => {
        if (this.#state.bodySource === source) return
        this.#state.bodySource = source
        this.#render()
      })
      group.append(btn)
    }
    return group
  }

  #captureTargets() {
    if (!this.#capture) return null
    return {
      ...this.#capture,
      getStep: () => ({ opId: this.#op.id, request: this.captureRequest() }),
    }
  }

  #captureButton() {
    const capture = this.#captureTargets()
    if (!capture) return null
    return captureButton(capture, capture.getStep, {
      classes: 'btn btn-xs btn-primary btn-soft gap-1',
      dropdownClasses: 'dropdown-end dropdown-bottom shrink-0 ms-auto',
    })
  }

  #exportSection() {
    const bar = exportBar(() => this.#exportEntry(), {
      getShareUrl: () => this.shareUrl(),
      capture: this.#captureTargets(),
    })
    this.#ui.exportBar = bar
    return el('div', 'border-t border-base-300 pt-2', bar.element)
  }

  #exportEntry() {
    if (this.#state.lastEntry) return this.#state.lastEntry
    return historyEntry({ op: this.#op, env: this.#envStore.selected(), built: this.#build() })
  }

  #proxySection() {
    if (!this.#proxyUrl) return null
    return proxyToggle((on) => {
      this.#state.proxyOn = on
    })
  }

  #sendRow() {
    const sendIcon = icon(SEND_SVG, 'inline-flex')
    const send = el('button', 'btn btn-primary min-w-32 gap-2', text(t('tryit.send')), sendIcon)
    send.type = 'button'
    send.addEventListener('click', () => this.#send())
    this.#ui.sendBtn = send
    const cancel = el('button', 'btn btn-ghost', text(t('tryit.cancel')))
    cancel.type = 'button'
    cancel.hidden = true
    cancel.addEventListener('click', () => this.#ui.abort?.abort())
    this.#ui.cancelBtn = cancel
    this.#ui.meter = createSendMeter({ onSettled: () => this.#responseView.flashFreshStatus() })
    return el('div', 'flex items-stretch gap-3', send, cancel, this.#ui.meter.node)
  }

  #languageRow() {
    const row = el('div', 'flex flex-wrap gap-1.5')
    row.setAttribute('role', 'group')
    row.setAttribute('aria-label', t('tryit.language'))
    for (const [key, mark] of SNIPPET_TARGETS) {
      const btn = el('button', TILE_CLASS.off, text(mark))
      btn.type = 'button'
      btn.dataset.snippetLang = key
      btn.title = t(`export.format.${key}`)
      btn.setAttribute('aria-label', t(`export.format.${key}`))
      btn.addEventListener('click', () => this.#pickLanguage(key))
      row.append(btn)
    }
    this.#ui.languageRow = row
    this.#syncLanguageTiles()
    return labeledBlock(t('tryit.language'), row)
  }

  #syncLanguageTiles() {
    for (const btn of this.#ui.languageRow.children) {
      const active = btn.dataset.snippetLang === this.#snippetLang
      btn.className = active ? TILE_CLASS.on : TILE_CLASS.off
      btn.setAttribute('aria-pressed', String(active))
    }
  }

  #pickLanguage(key) {
    if (this.#snippetLang === key) return
    const wasCurl = this.#snippetLang === 'curl'
    this.#snippetLang = key
    writePref('snippetLang', key)
    if (wasCurl || key === 'curl') {
      this.#render()
      return
    }
    this.#syncLanguageTiles()
    this.#refresh()
  }

  #curlSection() {
    const contents = this.#op.requestBody?.contents ?? []
    if (!SNIPPET_LANGUAGES[this.#snippetLang] && this.#snippetLang !== 'curl')
      this.#snippetLang = 'curl'
    this.#ui.curlPrefix = el('code', 'hljs text-xs whitespace-pre-wrap break-all block')

    const headerLeft = el(
      'div',
      'flex items-center gap-2 min-w-0',
      el('span', 'text-label uppercase text-white/60', text(t('tryit.request'))),
    )
    if (contents.length > 1) {
      const select = el(
        'select',
        'select select-xs w-auto font-mono bg-transparent! border-white/20',
      )
      select.setAttribute('aria-label', t('tryit.mediaType'))
      contents.forEach((content, i) => {
        const option = el('option', '', text(content.mediaType))
        option.value = String(i)
        option.selected = i === this.#state.mediaTypeIndex
        select.append(option)
      })
      select.addEventListener('change', () => this.#setMediaType(Number(select.value)))
      headerLeft.append(select)
    } else if (contents.length === 1) {
      headerLeft.append(
        el('span', 'text-[11px] font-mono text-white/60 truncate', text(contents[0].mediaType)),
      )
    }

    const copy = copyIconButton(() => this.#snippetSource(this.#build()))

    const hasBodyEditor =
      contents.length > 0 &&
      !this.#state.formFields &&
      this.#state.bodySource === 'text' &&
      this.#snippetLang === 'curl'
    const box = el(
      'div',
      'api-code-panel overflow-hidden',
      el(
        'div',
        'flex items-center justify-between gap-2 px-3 py-1 border-b border-white/10',
        headerLeft,
        copy,
      ),
      el('pre', `px-3 pt-3 ${hasBodyEditor ? '' : 'pb-3'}`, this.#ui.curlPrefix),
    )
    if (hasBodyEditor) {
      box.append(
        this.#bodyEditor(),
        el('div', 'px-3 pb-3 text-xs font-mono text-white/70', text("'")),
      )
    }
    const method = wireMethod(this.#op.verb ?? this.#op.method)
    if (!contents.length || canHaveBody(method)) return box
    return el(
      'div',
      'flex flex-col gap-1',
      el('p', 'text-xs text-faint', text(t('tryit.bodylessMethodNote', { method }))),
      box,
    )
  }

  #bodyEditor() {
    this.#ui.bodyHighlight = el(
      'code',
      'hljs language-json text-xs whitespace-pre-wrap break-all block',
    )
    const ta = el(
      'textarea',
      'absolute inset-0 w-full h-full px-3 resize-none bg-transparent text-transparent font-mono text-xs whitespace-pre-wrap break-all outline-none',
    )
    ta.value = this.#state.body
    ta.spellcheck = false
    ta.addEventListener('input', () => {
      this.#state.body = ta.value
      this.#syncBodyHighlight()
      this.#refresh()
    })
    this.#trackVarInput(ta, () => ta.value)
    this.#ui.bodyTextarea = ta
    const wrap = el('div', 'relative', el('pre', 'px-3', this.#ui.bodyHighlight), ta)
    this.#syncBodyHighlight()
    return wrap
  }

  #syncBodyHighlight() {
    if (!this.#ui.bodyHighlight) return
    const body = this.#state.body ?? ''
    const mediaType = this.#op.requestBody?.contents?.[this.#state.mediaTypeIndex]?.mediaType ?? ''
    // Trailing \n: `<pre>` does not render a last empty line, and the overlaid textarea would
    // overflow its background.
    if (/json/i.test(mediaType))
      this.#ui.bodyHighlight.innerHTML = highlightSource(`${body}\n`, 'json')
    else this.#ui.bodyHighlight.textContent = `${body}\n`
  }

  #setBodyValue(value) {
    this.#state.body = value
    if (this.#ui.bodyTextarea) this.#ui.bodyTextarea.value = value
    this.#syncBodyHighlight()
  }

  #varInputs = []
  #trackVarInput(input, getValue) {
    this.#varInputs.push(() => [{ input, getValue }])
  }

  #trackVarField(field) {
    this.#varInputs.push(() => field.varInputs())
  }

  #varEntries() {
    return this.#varInputs.flatMap((provider) => provider())
  }

  #snippetSource(built) {
    if (this.#snippetLang === 'curl') return toCurl(built)
    return SNIPPET_LANGUAGES[this.#snippetLang].generate(built)
  }

  #refresh() {
    const built = this.#build()
    if (this.#ui.bodyTextarea) {
      const prefix = toCurl({
        method: built.method,
        url: built.url,
        headers: built.headers,
        body: null,
      })
      this.#ui.curlPrefix.innerHTML = highlightSource(`${prefix} \\\n  --data '`, 'bash')
    } else {
      const hljsLang =
        this.#snippetLang === 'curl' ? 'bash' : SNIPPET_LANGUAGES[this.#snippetLang].hljs
      this.#ui.curlPrefix.innerHTML = highlightSource(this.#snippetSource(built), hljsLang)
    }
    const missing = new Set(built.missing)
    for (const { input, getValue } of this.#varEntries()) {
      const refs = referencedVariables(getValue())
      input.classList.toggle(
        'input-error',
        refs.some((name) => missing.has(name)),
      )
    }
    if (this.#ui.authSummary) {
      const injected = built.authInjection
      const lines = [
        ...Object.entries(injected?.headers ?? {}).map(([n, v]) => `${n}: ${v}`),
        ...Object.entries(injected?.query ?? {}).map(([n, v]) => `?${n}=${v}`),
        ...Object.entries(injected?.cookies ?? {}).map(([n, v]) => `Cookie: ${n}=${v}`),
      ]
      this.#ui.authSummary.textContent = lines.join('\n')
    }
    if (this.#ui.forbiddenHeadersNote) {
      const dropped = Object.entries(built.headers)
        .filter(([name, value]) => isForbiddenRequestHeader(name, value))
        .map(([name]) => name)
        .filter((name) => !(built.hasCookies && name.toLowerCase() === 'cookie'))
      this.#ui.forbiddenHeadersNote.hidden = !dropped.length
      this.#ui.forbiddenHeadersNote.textContent = dropped.length
        ? t('tryit.forbiddenHeadersNote', { names: dropped.join(', ') })
        : ''
    }
    this.#ui.exportBar?.refresh()
    this.dispatchEvent(new CustomEvent('tryit-state', { detail: this.currentValues() }))
    return built
  }

  async #send() {
    const built = this.#refresh()
    this.#ui.alerts.replaceChildren()

    const problems = []
    if (isForbiddenMethod(built.method))
      problems.push(t('tryit.forbiddenMethod', { method: wireMethod(built.method) }))
    const credMissing = this.#missingCredentials(built)
    const varMissing = built.missing.filter((name) => !credMissing.includes(name))
    if (credMissing.length)
      problems.push(t('tryit.credentialsMissing', { scheme: this.#state.authSchemeName }))
    if (varMissing.length) problems.push(t('tryit.missingVars', { names: varMissing.join(', ') }))
    for (const error of built.errors) {
      if (error.code === 'path-param-missing')
        problems.push(t('tryit.pathParamMissing', { name: error.name }))
      if (error.code === 'body-invalid-json') problems.push(t('tryit.bodyInvalidJson'))
      if (error.code === 'body-file-missing') problems.push(t('tryit.bodyFileMissing'))
      if (error.code === 'body-missing-required')
        problems.push(t('tryit.bodyMissingRequired', { name: error.name }))
    }
    if (problems.length) {
      this.#ui.alerts.append(...problems.map((message) => alertBox('alert-error', message)))
      announce(problems.join(' — '))
      this.#focusFirstProblem(built, credMissing)
      return
    }
    if (built.hasCookies) this.#ui.alerts.append(alertBox('alert-warning', t('tryit.cookieNote')))

    await this.#dispatch(built, {
      files: Object.fromEntries(
        (this.#state.formFields ?? []).filter((f) => f.file).map((f) => [f.name, f.file]),
      ),
      file: this.#state.bodySource === 'file' ? this.#state.bodyFile : null,
      rebuild: () => this.#build(),
    })
  }

  // `note` prefixes the outcome: announced separately within the live region delay, one of the
  // two would be lost.
  async #dispatch(built, { files = {}, file = null, rebuild = null, note = null } = {}) {
    this.#responseView.clearDraft()

    const env = this.#envStore.selected()
    const proxied = !!(this.#state.proxyOn && this.#proxyUrl)

    // Captured now: changing operation during the send rebuilds the panel and replaces
    // `#ui.meter`.
    const meter = this.#ui.meter
    const sendHadFocus = document.activeElement === this.#ui.sendBtn
    this.#ui.sendBtn.disabled = true
    const controller = new AbortController()
    this.#ui.abort = controller
    const cancelBtn = this.#ui.cancelBtn
    if (cancelBtn) {
      cancelBtn.hidden = false
      if (sendHadFocus) cancelBtn.focus()
    }

    const entry = historyEntry({ op: this.#op, env, built, proxied })
    Object.assign(entry, this.#entryDecorator?.(entry, this.#op) ?? {})
    this.#state.lastEntry = entry
    this.#ui.exportBar?.refresh()

    const result = await send(built, {
      proxyUrl: this.#proxyUrl,
      proxyEnabled: this.#state.proxyOn,
      credentials: this.#requestCredentials,
      files,
      file,
      meter,
      signal: controller.signal,
    })
    applyResult(entry, result)
    // Before the focus moves back below: `focus()` on a disabled button does nothing.
    this.#ui.sendBtn.disabled = false
    if (cancelBtn) {
      const hadFocus = document.activeElement === cancelBtn
      cancelBtn.hidden = true
      if (hadFocus) this.#ui.sendBtn.focus()
    }
    this.#ui.abort = null

    const spoken = (message) => announce([note, message].filter(Boolean).join(' — '))
    if (result.aborted) {
      this.#ui.alerts.append(alertBox('alert-info', t('tryit.canceled')))
      spoken(t('tryit.canceled'))
      return
    }
    if (result.error) {
      console.error('[api-doc] try-it fetch failed:', result.cause ?? result.error)
      this.#responseView.renderNetworkError(entry, result.url)
      spoken(this.#responseView.networkFailAnnouncement(entry))
    } else {
      this.#responseView.renderResponse(entry, { fresh: true })
      spoken(
        t('tryit.responseAnnounce', {
          status: [entry.response.status, entry.response.statusText].filter(Boolean).join(' '),
          ms: entry.durationMs,
        }),
      )
    }

    this.#history?.add(entry).catch((err) => console.error('[api-doc] history write failed:', err))

    const replayed =
      rebuild && (await this.#retryExpiredHostCredentials(entry, built, rebuild, { files, file }))

    // Once per Send: the scenario controller must not judge a 401 that was replayed.
    if (!replayed)
      this.dispatchEvent(new CustomEvent('tryit-response', { detail: { result, entry } }))
  }

  async #retryExpiredHostCredentials(entry, built, rebuild, { files, file }) {
    const host = this.#vars.host
    if (!host.hasProvider) return false
    if (entry.response?.status !== 401) return false
    if (!host.supplied(built.used)) return false

    if (!(await host.request('expired', this.#state.authSchemeName ?? undefined))) return false
    this.#ui.alerts.append(alertBox('alert-info', t('tryit.credHostRetried')))
    // No `rebuild`: its absence is what limits the replay to one.
    await this.#dispatch(rebuild(), { files, file, note: t('tryit.credHostRetried') })
    return true
  }

  #missingCredentials(built) {
    const scheme = this.#scheme()
    if (!scheme) return []
    const names = new Set(suggestedVariables(scheme))
    return built.missing.filter((name) => names.has(name))
  }

  #focusFirstProblem(built, credMissing = []) {
    const credInput = credMissing.length
      ? this.#ui.authDetails?.querySelector(`[data-cred-var="${CSS.escape(credMissing[0])}"]`)
      : null
    if (credInput) {
      this.#ui.authDetails.open = true
      credInput.focus()
      return
    }
    const missing = new Set(built.missing)
    const withMissingVar = this.#varEntries().find(({ getValue }) =>
      referencedVariables(getValue()).some((name) => missing.has(name)),
    )?.input
    const fromError = built.errors
      .map((error) => {
        if (error.code === 'path-param-missing') return this.#ui.paramInputs[`path:${error.name}`]
        if (error.code === 'body-file-missing') return this.#ui.bodyFileInput
        return this.#ui.bodyTextarea
      })
      .find(Boolean)
    ;(withMissingVar ?? fromError)?.focus()
  }

  showResponseExample(status) {
    this.#responseView.showExample(status)
  }
}

if (!customElements.get('api-try-it-panel'))
  customElements.define('api-try-it-panel', ApiTryItPanel)
