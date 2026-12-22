import { toDocsPageMarkdown } from '../export/docs-page-markdown.js'
import { t } from '../i18n/index.js'
import { pageHash } from '../router.js'
import { announce } from './a11y.js'
import { copyPageMenu } from './copy-page-menu.js'
import {
  decorateCallouts,
  decorateCodeHeaders,
  decorateCodeTabs,
  decorateProseTabs,
  interpolateVariables,
  plainText,
} from './docs-content.js'
import { docsPageSourceLabel, loadDocsPageSource } from './docs-source.js'
import { el, scrollToAnchor, text } from './dom.js'
import { decorateHeadings, docsMarkdownBlock, highlightCode, htmlBlock } from './markdown.js'
import { pagerSection } from './pager.js'

class MdPage extends HTMLElement {
  #page = null
  #anchor = null
  #pager = null
  #feedback = null
  #sections = null
  #tracking = null
  #presetActive = null
  #vars = null
  #onManageEnv = null
  #restoreVars = null
  #content = null
  #source = null
  #copySlot = null
  #rendered = null

  set page(page) {
    const same =
      this.#page?.slug === page?.slug && page && this.#rendered === docsPageSourceLabel(page)
    this.#page = page
    if (this.isConnected && !same) this.#render()
  }

  set pager(pager) {
    this.#pager = pager ?? null
  }

  set feedback(feedback) {
    this.#feedback = feedback ?? null
  }

  set variables(source) {
    this.#vars = source
    source.addEventListener('change', () => {
      if (!this.isConnected) return
      this.#interpolate()
    })
  }

  set onManageEnv(open) {
    this.#onManageEnv = open ?? null
  }

  set anchor(anchor) {
    this.#anchor = anchor
    this.#scrollToAnchor()
  }

  connectedCallback() {
    this.classList.add('block')
    if (this.#page) this.#render()
  }

  disconnectedCallback() {
    this.#sections?.disconnect()
    this.#sections = null
    this.#tracking?.abort()
    this.#tracking = null
    this.#presetActive = null
  }

  async #render() {
    const page = this.#page
    this.#sections?.disconnect()
    this.#sections = null
    this.#tracking?.abort()
    this.#tracking = null
    this.#presetActive = null
    const source = docsPageSourceLabel(page)
    if (this.#rendered !== source) {
      this.replaceChildren(
        el(
          'div',
          'flex items-center gap-2 py-8',
          el('span', 'loading loading-spinner'),
          el('span', '', text(t('app.loading'))),
        ),
      )
    }
    try {
      const { text: body, format } = await loadDocsPageSource(page)
      if (this.#page !== page) return
      const content =
        format === 'text'
          ? el('div', 'md-content', el('pre', 'whitespace-pre-wrap', el('code', '', text(body))))
          : format === 'html'
            ? htmlBlock(body)
            : (docsMarkdownBlock(body) ?? el('div'))
      if (page.changelog && format !== 'text') content.classList.add('md-changelog')
      // Anchors and highlighting run after these: callouts move paragraphs and tab groups hide
      // fences.
      if (format === 'markdown') {
        decorateCallouts(content)
        decorateCodeTabs(content)
        decorateProseTabs(content)
        decorateCodeHeaders(content)
      }
      if (format !== 'text') {
        decorateHeadings(content, (id) => pageHash(page.slug, id))
        highlightCode(content)
      }
      this.#content = format === 'markdown' ? content : null
      this.#restoreVars = null
      this.#source = { text: body, format }
      this.#copySlot = el('div', 'flex justify-end mb-2')
      this.replaceChildren(
        pageChrome(content, page.slug, this.#pager, this.#feedback, this.#copySlot),
      )
      this.#buildCopyMenu()
      this.#interpolate()
      this.#rendered = source
      this.#trackActiveSection()
      this.#scrollToAnchor()
    } catch (err) {
      if (this.#page !== page) return
      console.error('[api-doc] page load failed:', err)
      this.#rendered = null
      this.#content = null
      this.#restoreVars = null
      this.#source = null
      this.#copySlot = null
      const alert = el(
        'div',
        'alert alert-error',
        el('span', '', text(t('page.error', { url: source }))),
      )
      alert.setAttribute('role', 'alert')
      this.replaceChildren(alert)
    }
  }

  #buildCopyMenu() {
    if (!this.#copySlot || !this.#source) return
    const page = this.#page
    this.#copySlot.replaceChildren(
      copyPageMenu({
        markdown: () => toDocsPageMarkdown({ title: page.title, ...this.#source }),
        title: page.title,
        filename: `${page.slug}.md`,
        promptKey: 'doc.llmPromptPage',
      }),
    )
  }

  #interpolate() {
    if (!this.#content) return
    this.#restoreVars?.()
    this.#restoreVars = this.#vars
      ? interpolateVariables(this.#content, {
          variables: this.#vars.for(),
          onManageEnv: this.#onManageEnv,
        })
      : null
    this.#refreshToc()
  }

  #refreshToc() {
    const labels = new Map(tocEntries(this.#content).map((entry) => [entry.id, entry.label]))
    for (const link of this.querySelectorAll('a[data-toc-id]')) {
      const label = labels.get(link.dataset.tocId)
      if (label !== undefined && link.textContent !== label) link.textContent = label
    }
  }

  #scrollToAnchor() {
    scrollToAnchor(this, this.#anchor)
    if (this.#anchor) this.#presetActive?.(this.#anchor)
  }

  #trackActiveSection() {
    const links = [...this.querySelectorAll('a[data-toc-id]')]
    const headings = [...this.querySelectorAll('.md-content h2[id], .md-content h3[id]')]
    if (!links.length || !headings.length) return
    let active = -1
    const apply = (index) => {
      if (index === active) return
      active = index
      const id = headings[index]?.id
      for (const link of links) {
        const on = link.dataset.tocId === id
        link.classList.toggle('md-toc-active', on)
        if (on) link.setAttribute('aria-current', 'true')
        else link.removeAttribute('aria-current')
      }
    }
    // Released by wheel, touch or key, never by `scroll`: a ToC click's own smooth scroll fires
    // it too.
    let pinned = false
    this.#tracking?.abort()
    const tracking = new AbortController()
    this.#tracking = tracking
    for (const event of ['wheel', 'touchmove', 'keydown']) {
      window.addEventListener(
        event,
        () => {
          pinned = false
        },
        { passive: true, signal: tracking.signal },
      )
    }
    this.#presetActive = (id) => {
      const index = headings.findIndex((heading) => heading.id === id)
      if (index < 0) return
      apply(index)
      pinned = true
    }
    const inZone = new Set()
    this.#sections = new IntersectionObserver(
      (entries) => {
        let fallback = active
        for (const entry of entries) {
          const index = headings.indexOf(entry.target)
          if (index < 0) continue
          if (entry.isIntersecting) inZone.add(index)
          else {
            inZone.delete(index)
            if (
              index === fallback &&
              entry.boundingClientRect.top >= (entry.rootBounds?.bottom ?? 0)
            ) {
              fallback = index - 1
            }
          }
        }
        // Zones are tracked even while pinned: the first delivery after release relies on them.
        if (!pinned) apply(inZone.size ? Math.max(...inZone) : fallback)
      },
      { rootMargin: '0px 0px -75% 0px' },
    )
    for (const heading of headings) this.#sections.observe(heading)
  }
}

function pageChrome(content, slug, pager, feedback, copySlot) {
  const entries = tocEntries(content)
  const column = el(
    'div',
    'min-w-0 flex-1 max-w-3xl',
    copySlot,
    entries.length ? tocDropdown(entries, slug) : null,
    content,
    feedback ? feedbackRow(feedback, slug) : null,
    docsPager(pager),
  )
  return el(
    'div',
    'flex items-start gap-8',
    column,
    entries.length ? tocAside(entries, slug) : null,
  )
}

function tocEntries(content) {
  return [...content.querySelectorAll('h2[id], h3[id]')].map((heading) => ({
    id: heading.id,
    // Not `textContent`: a masked variable chip would put its dots in the table of contents.
    label: [...heading.childNodes]
      .filter(
        (node) => !(node.nodeType === Node.ELEMENT_NODE && node.classList.contains('md-anchor')),
      )
      .map((node) => plainText(node))
      .join('')
      .trim(),
    depth: heading.tagName === 'H3' ? 1 : 0,
  }))
}

function tocList(entries, slug) {
  const list = el('ul', 'menu menu-sm w-full px-0 gap-0')
  for (const entry of entries) {
    const link = el('a', entry.depth ? 'ps-6 truncate' : 'truncate', text(entry.label))
    link.href = pageHash(slug, entry.id)
    link.dataset.tocId = entry.id
    list.append(el('li', 'max-w-full', link))
  }
  return list
}

function tocAside(entries, slug) {
  const nav = el(
    'nav',
    'hidden xl:block w-56 shrink-0 sticky top-0 max-h-[80vh] overflow-y-auto',
    el('p', 'text-label uppercase text-subtle px-2 pb-1', text(t('page.toc'))),
    tocList(entries, slug),
  )
  nav.setAttribute('aria-label', t('page.toc'))
  return nav
}

function tocDropdown(entries, slug) {
  const details = el(
    'details',
    'xl:hidden mb-4 rounded-box border border-base-300',
    el('summary', 'px-3 py-2 text-sm font-medium cursor-pointer', text(t('page.toc'))),
    el('div', 'px-1 pb-2', tocList(entries, slug)),
  )
  const nav = el('nav', 'xl:hidden', details)
  nav.setAttribute('aria-label', t('page.toc'))
  return nav
}

function feedbackRow(feedback, slug) {
  const outcome = el('span', 'text-sm')
  const buttons = [
    { verdict: 'up', label: t('page.feedback.yes') },
    { verdict: 'down', label: t('page.feedback.no') },
  ].map(({ verdict, label }) => {
    const button = el('button', 'btn btn-sm', text(label))
    button.type = 'button'
    button.dataset.feedbackVerdict = verdict
    return button
  })
  const send = async (verdict) => {
    for (const button of buttons) button.disabled = true
    outcome.textContent = ''
    outcome.classList.remove('text-error')
    try {
      const response = await fetch(feedback.url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ page: slug, verdict }),
      })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      for (const button of buttons) button.remove()
      outcome.textContent = t('page.feedback.thanks')
      announce(t('page.feedback.thanks'))
    } catch {
      for (const button of buttons) button.disabled = false
      outcome.textContent = t('page.feedback.error')
      outcome.classList.add('text-error')
      announce(t('page.feedback.error'))
    }
  }
  for (const button of buttons) {
    button.addEventListener('click', () => send(button.dataset.feedbackVerdict))
  }
  const row = el(
    'div',
    'mt-section flex flex-wrap items-center gap-3 border-t border-base-300 pt-block',
    el('span', 'text-sm text-subtle', text(t('page.feedback.question'))),
    ...buttons,
    outcome,
  )
  row.dataset.feedback = ''
  return row
}

const PAGER_LABELS = { prev: 'page.prev', next: 'page.next', section: 'page.pager' }

function docsPager(pager) {
  const slot = (page) =>
    page && { href: pageHash(page.slug), label: page.title, dataset: { pagerSlug: page.slug } }
  return pagerSection({ prev: slot(pager?.prev), next: slot(pager?.next) }, PAGER_LABELS)
}

if (!customElements.get('md-page')) customElements.define('md-page', MdPage)
