import { mayHoldVariables, segmentVariables } from '../docs/vars.js'
import { MASK } from '../export/redact.js'
import { t } from '../i18n/index.js'
import { readPref, writePref } from '../storage/prefs.js'
import { linkTabPanel, wireTablist } from './a11y.js'
import { hoverCopyButton } from './copy-button.js'
import { el, icon, text } from './dom.js'
import {
  CALLOUT_CAUTION_SVG,
  CALLOUT_IMPORTANT_SVG,
  CALLOUT_NOTE_SVG,
  CALLOUT_TIP_SVG,
  CALLOUT_WARNING_SVG,
} from './icons.js'

const CALLOUT_ALERT = {
  NOTE: 'alert-info',
  TIP: 'alert-success',
  IMPORTANT: 'alert-info',
  WARNING: 'alert-warning',
  CAUTION: 'alert-error',
}

const CALLOUT_ICON = {
  NOTE: CALLOUT_NOTE_SVG,
  TIP: CALLOUT_TIP_SVG,
  IMPORTANT: CALLOUT_IMPORTANT_SVG,
  WARNING: CALLOUT_WARNING_SVG,
  CAUTION: CALLOUT_CAUTION_SVG,
}

const CALLOUT_MARKER = /^\s*\[!([A-Z]+)\]\s*/

export function decorateCallouts(root) {
  for (const quote of root.querySelectorAll('blockquote')) {
    const first = quote.firstElementChild
    if (first?.tagName !== 'P') continue
    const match = CALLOUT_MARKER.exec(first.textContent ?? '')
    const type = match?.[1]
    if (!type || !CALLOUT_ALERT[type]) continue
    first.textContent = (first.textContent ?? '').replace(CALLOUT_MARKER, '')
    if (!first.textContent.trim()) first.remove()

    const body = el('div', 'min-w-0')
    body.append(...quote.childNodes)
    const callout = el(
      'div',
      `alert ${CALLOUT_ALERT[type]} alert-soft md-callout items-start gap-3 my-3`,
      icon(CALLOUT_ICON[type]),
      el(
        'div',
        'min-w-0',
        el('p', 'font-semibold', text(t(`page.callout.${type.toLowerCase()}`))),
        body,
      ),
    )
    // No `role="alert"`: this is static prose, not a live region.
    quote.replaceWith(callout)
  }
}

export function decorateCodeHeaders(root) {
  for (const pre of root.querySelectorAll('pre')) {
    if (pre.closest('[data-code-tabs]')) continue
    const code = pre.querySelector(':scope > code')
    if (!code) continue
    const lang = [...code.classList]
      .find((cls) => cls.startsWith('language-'))
      ?.slice('language-'.length)
    const wrapper = el('div', 'md-code group')
    pre.replaceWith(wrapper)
    wrapper.append(
      el(
        'div',
        'md-code-header',
        el('span', 'md-code-lang', text(lang ?? '')),
        hoverCopyButton(() => plainText(code), t('page.copyCode')),
      ),
      pre,
    )
  }
}

export function plainText(node) {
  if (node.nodeType === Node.TEXT_NODE) return node.nodeValue
  if (node.nodeType !== Node.ELEMENT_NODE) return ''
  if (node.dataset.copyText !== undefined) return node.dataset.copyText
  let out = ''
  for (const child of node.childNodes) out += plainText(child)
  return out
}

const CODE_LANG_KEY = 'code-lang'

export function decorateCodeTabs(root) {
  const groups = []
  for (const container of root.querySelectorAll('[data-code-tabs]')) {
    const group = buildTabGroup(container, {
      panels: ':scope > pre',
      label: t('page.codeTabs'),
      onPick: (lang) => {
        writePref(CODE_LANG_KEY, lang)
        for (const other of groups) other.select(lang)
      },
    })
    if (group) groups.push(group)
  }
  const preferred = readPref(CODE_LANG_KEY)
  for (const group of groups) group.select(preferred)
}

export function decorateProseTabs(root) {
  for (const container of root.querySelectorAll('[data-prose-tabs]')) {
    buildTabGroup(container, {
      panels: ':scope > section',
      label: t('page.proseTabs'),
    })?.select()
  }
}

function buildTabGroup(container, { panels: selector, label, onPick }) {
  const panels = [...container.querySelectorAll(selector)]
  if (panels.length < 2) return null
  const langs = panels.map((panel) => panel.dataset.tabLang || panel.dataset.tabLabel || '')
  const tablist = el('div', 'tabs tabs-box tabs-sm w-fit max-w-full overflow-x-auto')
  tablist.setAttribute('role', 'tablist')
  tablist.setAttribute('aria-label', label)
  const tabs = panels.map((panel) => {
    const tab = el('button', 'tab', text(panel.dataset.tabLabel || ''))
    tab.type = 'button'
    return tab
  })
  tablist.append(...tabs)
  panels.forEach((panel, i) => {
    linkTabPanel([tabs[i]], panel)
  })

  const show = (index) => {
    tabs.forEach((tab, i) => {
      tab.classList.toggle('tab-active', i === index)
    })
    panels.forEach((panel, i) => {
      panel.classList.toggle('hidden', i !== index)
    })
    activate(index)
  }
  const activate = wireTablist(tablist, tabs, (index) => {
    show(index)
    onPick?.(langs[index])
  })
  container.classList.add('flex', 'flex-col', 'gap-1', 'my-3')
  container.prepend(tablist)

  return { select: (lang) => show(Math.max(0, langs.indexOf(lang))) }
}

// Runs after sanitizing and inserts text nodes only: a value can never become markup.
export function interpolateVariables(root, { variables = {}, onManageEnv = null } = {}) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const targets = []
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (mayHoldVariables(node.nodeValue)) targets.push(node)
  }
  const replaced = targets.map((node) => {
    const segments = segmentVariables(node.nodeValue, variables)
    const replacements = segments.map((segment) => segmentNode(segment, onManageEnv))
    node.replaceWith(...replacements)
    return { node, replacements }
  })
  return () => {
    for (const { node, replacements } of replaced) {
      replacements[0].replaceWith(node)
      for (let i = 1; i < replacements.length; i++) replacements[i].remove()
    }
  }
}

function segmentNode(segment, onManageEnv) {
  if (segment.kind === 'value') return text(segment.value)
  if (segment.kind === 'masked') return maskedChip(segment.name)
  if (segment.kind === 'missing') return missingChip(segment.name, onManageEnv)
  return text(segment.text)
}

function varChip(chip, name, labelKey) {
  chip.setAttribute('aria-label', t(labelKey, { name }))
  chip.dataset.copyText = `{{${name}}}`
  chip.dataset.varName = name
  // ARIA forbids `aria-label` on a bare `<span>`: the role is what allows it.
  if (chip.tagName !== 'BUTTON') chip.setAttribute('role', 'img')
  return chip
}

function maskedChip(name) {
  return varChip(
    el(
      'span',
      'md-var md-var-masked',
      el('span', '', text(name)),
      el('span', 'md-var-dots text-faint', text(MASK)),
    ),
    name,
    'page.vars.masked',
  )
}

function missingChip(name, onManageEnv) {
  const chip = el(onManageEnv ? 'button' : 'span', 'md-var md-var-missing', text(name))
  chip.dataset.varMissing = ''
  if (onManageEnv) {
    chip.type = 'button'
    chip.addEventListener('click', () => onManageEnv())
  }
  return varChip(chip, name, onManageEnv ? 'page.vars.missing' : 'page.vars.missingLocked')
}
