import { docsZoneEntries } from '../docs/pages.js'
import { t } from '../i18n/index.js'
import { firstCallHash, homeHash, opHash, overviewHash, pageHash, scenarioHash } from '../router.js'
import { changeDot } from './change-badge.js'
import { el, externalLink, icon, text, tooltipText } from './dom.js'
import { externalDocsLink } from './external-docs.js'
import {
  COLLAPSE_SVG,
  EXTERNAL_SVG_SM,
  SCENARIO_CONFIG_SVG,
  SCENARIO_LOCAL_SVG,
  SCENARIO_START_SVG,
  SEND_SVG,
  SPEC_DOC_SVG,
} from './icons.js'
import { methodBadgeClass } from './method-colors.js'

class ApiNav extends HTMLElement {
  #model = null
  #docs = []
  #docsError = null
  #homeSlug = null
  #activeId = null
  #activePage = null
  #activeOverview = false
  #activeFirstCall = false
  #firstCall = false
  #activeScenario = null
  #scenarios = []
  #scenariosEnabled = true
  #openGroups = new Set()
  #docsGroupOpen = new Map()

  set scenariosEnabled(enabled) {
    this.#scenariosEnabled = enabled !== false
    if (this.isConnected) this.#renderList()
  }

  set firstCall(enabled) {
    this.#firstCall = enabled === true
    if (this.isConnected) this.#renderList()
  }

  onNewScenario = null

  set model(model) {
    this.#model = model
    if (this.isConnected) this.#renderList()
  }

  #changes = null
  set changes(byOp) {
    this.#changes = byOp ?? null
    if (this.isConnected) this.#renderList()
  }

  set docs(entries) {
    this.#docs = entries ?? []
    if (this.isConnected) this.#renderList()
  }

  set docsError(url) {
    this.#docsError = url ?? null
    if (this.isConnected) this.#renderList()
  }

  set homeSlug(slug) {
    this.#homeSlug = slug ?? null
    if (this.isConnected) this.#renderList()
  }

  set scenarios(scenarios) {
    this.#scenarios = scenarios ?? []
    if (this.isConnected) this.#renderList()
  }

  #defaultOpened = false

  #applyDefaultOpen() {
    if (this.#defaultOpened) return
    if (this.#activeId) {
      this.#defaultOpened = true
      return
    }
    const first = this.querySelector('details[data-group]')
    if (!first) return
    this.#defaultOpened = true
    const key = first.dataset.group
    this.#openGroups.add(key)
    this.#groupBuilders.get(key)?.()
    first.open = true
  }

  set route(route) {
    this.#activeId = route.type === 'op' ? route.id : null
    this.#activePage =
      route.type === 'page' ? route.id : route.type === null ? this.#homeSlug : null
    this.#activeOverview = route.type === 'overview'
    this.#activeFirstCall = route.type === 'first-call'
    this.#activeScenario = route.type === 'scenario' ? route.id : null
    if (this.#activeId && this.#model) {
      const group = this.#model.groups.find((g) => g.operationIds.includes(this.#activeId))
      for (const ancestor of group ? this.#ancestry(group) : []) {
        const key = ancestor.tag ?? ''
        this.#openGroups.add(key)
        // Built before `open`: the `toggle` event is queued, and `#highlight()` below needs the
        // link now.
        this.#groupBuilders.get(key)?.()
        const details = this.querySelector(`details[data-group="${CSS.escape(key)}"]`)
        if (details) details.open = true
      }
    }
    this.#applyDefaultOpen()
    if (this.#activePage) {
      const group = this.#docs.find(
        (entry) =>
          entry.kind === 'group' &&
          entry.entries.some((child) => child.kind === 'page' && child.slug === this.#activePage),
      )
      if (group) {
        this.#docsGroupOpen.set(group.id, true)
        const details = this.querySelector(`details[data-docs-group="${CSS.escape(group.id)}"]`)
        if (details) details.open = true
      }
    }
    this.#highlight()
  }

  #ancestry(group) {
    const byTag = new Map(this.#model.groups.map((g) => [g.tag, g]))
    const chain = [group]
    const seen = new Set([group.tag])
    for (let up = byTag.get(group.parent); up && !seen.has(up.tag); up = byTag.get(up.parent)) {
      seen.add(up.tag)
      chain.unshift(up)
    }
    return chain
  }

  connectedCallback() {
    this.classList.add('block')
    this.#collapseBtn = el(
      'button',
      'btn btn-ghost btn-sm btn-square shrink-0 opacity-50 hover:opacity-100',
    )
    this.#collapseBtn.type = 'button'
    this.#collapseBtn.innerHTML = COLLAPSE_SVG
    this.#collapseBtn.dataset.collapseGroups = ''
    this.#collapseBtn.setAttribute('aria-label', t('nav.collapseAll'))
    this.#collapseBtn.title = t('nav.collapseAll')
    this.#collapseBtn.addEventListener('click', () => this.#collapseAll())
    this.#listBox = el('div', 'px-3 pb-3')
    this.replaceChildren(
      el(
        'div',
        'sticky top-0 z-10 bg-base-100 px-3 py-2 flex items-center justify-end',
        this.#collapseBtn,
      ),
      this.#listBox,
    )
    if (this.#model) this.#renderList()
  }

  #collapseBtn = null

  #collapseAll() {
    for (const details of this.querySelectorAll('details[data-group], details[data-docs-group]')) {
      details.open = false
    }
  }

  #listBox = null

  #groupBuilders = new Map()

  #renderList() {
    if (!this.#listBox || !this.#model) return
    const byId = new Map(this.#model.operations.map((op) => [op.id, op]))
    const list = el('ul', 'menu w-full px-0')
    let filled = false
    const section = (...items) => {
      const nodes = items.filter(Boolean)
      if (!nodes.length) return
      if (filled) list.append(el('li', 'pointer-events-none', el('div', 'divider my-1')))
      list.append(...nodes)
      filled = true
    }
    let total = 0
    const docsItems = this.#docsItems('top')
    const trailingDocsItems = this.#docsItems('bottom')
    total += docsItems.length + trailingDocsItems.length
    section(docsItems.length ? sectionTitle(t('nav.pagesSection')) : null, ...docsItems)
    section(...this.#scenarioSection())
    const hasGroups = this.#model.groups.some((group) =>
      group.operationIds.some((id) => byId.has(id)),
    )
    this.#collapseBtn?.classList.toggle(
      'hidden',
      !hasGroups && !this.#docs.some((entry) => entry.kind === 'group'),
    )
    const groupItems = []
    this.#groupBuilders = new Map()
    const childGroups = new Map()
    const rootGroups = []
    for (const group of this.#model.groups) {
      if (!group.parent) rootGroups.push(group)
      else if (childGroups.has(group.parent)) childGroups.get(group.parent).push(group)
      else childGroups.set(group.parent, [group])
    }
    const subtreeOps = (group, into = new Map()) => {
      for (const id of group.operationIds) {
        const op = byId.get(id)
        if (op) into.set(id, op)
      }
      for (const child of childGroups.get(group.tag) ?? []) subtreeOps(child, into)
      return into
    }
    const groupItem = (group) => {
      const ops = group.operationIds.map((id) => byId.get(id)).filter(Boolean)
      const childItems = (childGroups.get(group.tag) ?? []).map(groupItem).filter(Boolean)
      if (!ops.length && !childItems.length) return null
      total += ops.length
      const key = group.tag ?? ''
      // `max-w-full` is needed at every level: otherwise the nowrap labels widen the whole menu
      // instead of truncating.
      const sub = el('ul', 'max-w-full')
      // Also called on summary click: `toggle` fires in a later task, and the group would first
      // paint empty.
      let built = false
      const build = () => {
        if (built) return
        built = true
        const anchor = childItems[0] ?? null
        const tagDocs = externalDocsLink(group.externalDocs, 'text-xs text-subtle gap-1 truncate')
        if (tagDocs) sub.insertBefore(el('li', 'max-w-full', tagDocs), anchor)
        for (const op of ops) {
          const link = el(
            'a',
            'flex items-center gap-2 w-full min-w-0',
            this.#dotFor(op.id),
            el('span', 'grow min-w-0 truncate', text(op.summary || op.path)),
            el('span', methodBadgeClass(op.method), text(op.method)),
          )
          link.href = opHash(op.id)
          link.dataset.opId = op.id
          link.title = `${op.method.toUpperCase()} ${op.path}`
          sub.insertBefore(el('li', 'max-w-full', link), anchor)
        }
      }
      this.#groupBuilders.set(key, build)
      sub.append(...childItems)
      const held = subtreeOps(group)
      const groupDot = this.#groupDot([...held.values()])
      const summary = el(
        'summary',
        'font-medium',
        groupDot,
        el('span', 'truncate', text(group.summary ?? group.tag ?? t('nav.otherGroup'))),
        el(
          'span',
          'justify-self-start self-center shrink-0 rounded-full bg-base-content/5 px-1.5 py-0.5 text-[10px] font-mono leading-none tabular-nums text-subtle',
          text(String(held.size)),
        ),
      )
      const description = tooltipText(group.description)
      if (description) summary.title = description
      const details = el('details', 'max-w-full', summary, sub)
      details.dataset.group = key
      details.dataset.ops = ops.map((op) => op.id).join(' ')
      details.open = this.#openGroups.has(key) || held.has(this.#activeId)
      if (details.open) build()
      summary.addEventListener('click', build)
      details.addEventListener('toggle', () => {
        if (details.open) {
          build()
          this.#openGroups.add(key)
        } else this.#openGroups.delete(key)
      })
      return el('li', 'max-w-full', details)
    }
    let firstKey = null
    for (const group of rootGroups) {
      const item = groupItem(group)
      if (!item) continue
      if (firstKey === null) firstKey = group.tag ?? ''
      groupItems.push(item)
    }
    // Built even when closed: the perf e2e waits for these links as proof that the reference
    // rendered.
    if (firstKey !== null) this.#groupBuilders.get(firstKey)?.()
    const overviewItem = this.#homeSlug ? this.#overviewItem() : null
    const firstCallItem = this.#firstCall ? this.#firstCallItem() : null
    section(
      hasGroups || overviewItem || firstCallItem ? sectionTitle(t('nav.endpointsSection')) : null,
      firstCallItem,
      overviewItem,
      ...groupItems,
    )
    const webhooks = this.#model.webhooks ?? []
    total += webhooks.length
    section(
      webhooks.length ? sectionTitle(t('nav.webhooksSection')) : null,
      ...webhooks.map((wh) => {
        const link = el(
          'a',
          'flex items-center gap-2 w-full min-w-0',
          this.#dotFor(wh.id),
          el('span', 'grow min-w-0 truncate', text(wh.summary || wh.name)),
          el('span', methodBadgeClass(wh.method), text(wh.method)),
        )
        link.href = opHash(wh.id)
        link.dataset.opId = wh.id
        link.title = `${wh.method.toUpperCase()} ${wh.name}`
        return el('li', 'max-w-full', link)
      }),
    )
    section(...trailingDocsItems)
    if (!total) {
      section(
        el(
          'li',
          'pointer-events-none',
          el('p', 'text-sm text-subtle px-2 py-4', text(t('nav.noResults'))),
        ),
      )
    }
    this.#listBox.replaceChildren(list)
    this.#applyDefaultOpen()
    this.#highlight()
  }

  #docsItems(zone) {
    if (this.#docsError && zone === 'top') {
      const alert = el(
        'p',
        'alert alert-error alert-soft text-xs mx-2 my-1',
        text(t('nav.docsError', { url: this.#docsError })),
      )
      return [el('li', 'pointer-events-none', alert)]
    }
    const items = []
    for (const entry of docsZoneEntries(this.#docs, zone)) {
      if (entry.kind === 'page') items.push(this.#docsPageItem(entry))
      else if (entry.kind === 'link') items.push(this.#docsLinkItem(entry))
      else if (entry.kind === 'group') {
        const group = this.#docsGroupItem(entry)
        if (group) items.push(group)
      }
    }
    return items
  }

  #firstCallItem() {
    const link = el(
      'a',
      'flex items-center gap-2 w-full min-w-0',
      icon(SEND_SVG, 'text-subtle shrink-0'),
      el('span', 'grow min-w-0 truncate', text(t('nav.firstCall'))),
    )
    link.href = firstCallHash()
    link.dataset.firstCall = ''
    return el('li', 'max-w-full', link)
  }

  #overviewItem() {
    const link = el(
      'a',
      'flex items-center gap-2 w-full min-w-0',
      icon(SPEC_DOC_SVG, 'text-subtle shrink-0'),
      el('span', 'grow min-w-0 truncate', text(t('nav.overview'))),
    )
    link.href = overviewHash()
    link.dataset.overview = ''
    return el('li', 'max-w-full', link)
  }

  #docsPageItem(page) {
    const link = el(
      'a',
      'flex items-center gap-2 w-full min-w-0',
      el('span', 'grow min-w-0 truncate', text(page.title)),
    )
    link.href = page.slug === this.#homeSlug ? homeHash() : pageHash(page.slug)
    link.dataset.pageSlug = page.slug
    return el('li', 'max-w-full', link)
  }

  #docsLinkItem(entry) {
    const link = externalLink(
      'flex items-center gap-2 w-full min-w-0',
      entry.href,
      el('span', 'grow min-w-0 truncate', text(entry.title)),
      icon(EXTERNAL_SVG_SM, 'text-subtle shrink-0'),
      el('span', 'sr-only', text(` ${t('nav.externalLink')}`)),
    )
    link.title = entry.href
    return el('li', 'max-w-full', link)
  }

  #docsGroupItem(group) {
    if (!group.entries.length) return null
    const sub = el('ul', 'max-w-full')
    for (const child of group.entries) {
      sub.append(child.kind === 'link' ? this.#docsLinkItem(child) : this.#docsPageItem(child))
    }
    const summary = el('summary', 'font-medium', el('span', 'truncate', text(group.title)))
    const details = el('details', 'max-w-full', summary, sub)
    details.dataset.docsGroup = group.id
    const holdsActive = group.entries.some(
      (child) => child.kind === 'page' && child.slug === this.#activePage,
    )
    details.open = (this.#docsGroupOpen.get(group.id) ?? !group.collapsed) || holdsActive
    details.addEventListener('toggle', () => this.#docsGroupOpen.set(group.id, details.open))
    return el('li', 'max-w-full', details)
  }

  #scenarioSection() {
    if (!this.#scenariosEnabled) return []
    if (!this.#scenarios.length) {
      const entry = el(
        'button',
        'flex items-center gap-2 w-full min-w-0',
        scenarioIcon('start'),
        el('span', 'grow min-w-0 truncate', text(t('nav.scenariosSection'))),
      )
      entry.type = 'button'
      entry.dataset.scenarioStart = ''
      entry.title = t('nav.scenariosStartHint')
      entry.addEventListener('click', () => this.onNewScenario?.())
      return [el('li', 'max-w-full', entry)]
    }
    return [sectionTitle(t('nav.scenariosSection')), ...this.#scenarioItems()]
  }

  #scenarioItems() {
    const items = this.#scenarios.map((scenario) => {
      const link = el(
        'a',
        'flex items-center gap-2 w-full min-w-0',
        scenarioIcon(scenario.source),
        el('span', 'grow min-w-0 truncate', text(scenario.title || scenario.id)),
      )
      link.href = scenarioHash(scenario.id)
      link.dataset.scenarioId = scenario.id
      return el('li', 'max-w-full', link)
    })
    const create = el(
      'button',
      'flex items-center gap-2 w-full min-w-0 text-primary',
      text(t('scenario.new')),
    )
    create.type = 'button'
    create.addEventListener('click', () => this.onNewScenario?.())
    return [...items, el('li', 'max-w-full', create)]
  }

  #dotFor(opId) {
    return changeDot(this.#changes?.[opId]?.status)
  }

  #groupDot(ops) {
    if (!this.#changes) return null
    const statuses = ops.map((op) => this.#changes[op.id]?.status).filter(Boolean)
    if (!statuses.length) return null
    const dot = changeDot(
      statuses.includes('changed') ? 'changed' : 'added',
      t('changelog.mark.group', { count: statuses.length }),
    )
    dot.classList.add('justify-self-start', 'self-center')
    return dot
  }

  #scrolledKey = null

  #highlight() {
    const marks = [
      ['[data-op-id]', (link) => link.dataset.opId === this.#activeId],
      ['[data-page-slug]', (link) => link.dataset.pageSlug === this.#activePage],
      ['[data-scenario-id]', (link) => link.dataset.scenarioId === this.#activeScenario],
      ['[data-overview]', () => this.#activeOverview],
      ['[data-first-call]', () => this.#activeFirstCall],
    ]
    for (const [selector, isActive] of marks) {
      for (const link of this.querySelectorAll(selector)) {
        link.classList.toggle('menu-active', isActive(link))
      }
    }
    const key = this.#activeId
      ? `op:${this.#activeId}`
      : this.#activePage
        ? `page:${this.#activePage}`
        : null
    if (!key) {
      this.#scrolledKey = null
      return
    }
    if (key === this.#scrolledKey) return
    const link = this.#activeId
      ? this.querySelector(`[data-op-id="${CSS.escape(this.#activeId)}"]`)
      : this.querySelector(`[data-page-slug="${CSS.escape(this.#activePage)}"]`)
    if (link) {
      revealInScroller(link)
      this.#scrolledKey = key
    }
  }
}

// Not `scrollIntoView`: in Chromium it also moves the focus starting point, so the first Tab
// would land mid-list.
function revealInScroller(node) {
  let scroller = node.parentElement
  while (scroller) {
    const overflow = getComputedStyle(scroller).overflowY
    if (
      (overflow === 'auto' || overflow === 'scroll') &&
      scroller.scrollHeight > scroller.clientHeight
    )
      break
    scroller = scroller.parentElement
  }
  if (!scroller) return
  const style = getComputedStyle(scroller)
  const box = node.getBoundingClientRect()
  const view = scroller.getBoundingClientRect()
  const top = view.top + (parseFloat(style.scrollPaddingTop) || 0)
  const bottom = view.bottom - (parseFloat(style.scrollPaddingBottom) || 0)
  if (box.top < top) scroller.scrollTop -= top - box.top
  else if (box.bottom > bottom) scroller.scrollTop += box.bottom - bottom
}

const SCENARIO_ICONS = { config: SCENARIO_CONFIG_SVG, start: SCENARIO_START_SVG }

function scenarioIcon(source) {
  return icon(SCENARIO_ICONS[source] ?? SCENARIO_LOCAL_SVG, 'text-subtle shrink-0')
}

function sectionTitle(label) {
  return el('li', 'menu-title uppercase text-label', text(label))
}

if (!customElements.get('api-nav')) customElements.define('api-nav', ApiNav)
