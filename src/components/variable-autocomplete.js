import { t } from '../i18n/index.js'
import { anchoredList } from './anchored-list.js'
import { el, text } from './dom.js'

const TRIGGER_RE = /\{\{([\w.-]*)$/
const MAX_ITEMS = 12

let seq = 0

export function attachVariableAutocomplete(root, getVariables) {
  const popover = anchoredList('min-w-56')
  popover.list.id = `api-var-complete-${++seq}`

  let field = null
  let anchorAt = 0
  let shown = []
  let active = 0

  const close = () => {
    if (!popover.isOpen()) return
    popover.close()
    field?.removeAttribute('aria-expanded')
    field?.removeAttribute('aria-activedescendant')
    field = null
    shown = []
  }

  const render = () => {
    popover.list.replaceChildren(
      ...shown.map((variable, index) => {
        const item = el(
          'button',
          'flex items-center gap-2',
          el('span', 'font-mono text-xs grow truncate', text(`{{${variable.name}}}`)),
          el('span', 'text-[10px] text-subtle shrink-0', text(sourceLabel(variable))),
        )
        item.type = 'button'
        item.id = `${popover.list.id}-${index}`
        item.setAttribute('role', 'option')
        item.setAttribute('aria-selected', String(index === active))
        if (index === active) item.classList.add('menu-active')
        // Keeps the focus in the field: `focusout` would close the list before the click lands.
        item.addEventListener('mousedown', (event) => event.preventDefault())
        item.addEventListener('click', () => pick(variable))
        return el('li', '', item)
      }),
    )
    field.setAttribute('aria-activedescendant', `${popover.list.id}-${active}`)
  }

  const openFor = (target) => {
    const found = triggerAt(target)
    if (!found) return close()
    const needle = found.prefix.toLowerCase()
    const matches = (getVariables() ?? [])
      .filter((variable) => variable.name.toLowerCase().includes(needle))
      .slice(0, MAX_ITEMS)
    if (!matches.length) return close()
    field = target
    anchorAt = found.start
    shown = matches
    active = 0
    render()
    popover.open(target, close)
    field.setAttribute('aria-expanded', 'true')
    popover.list.children[0]?.scrollIntoView({ block: 'nearest' })
  }

  const pick = (variable) => {
    const target = field
    const start = anchorAt
    const caret = target.selectionStart
    const after = target.value.slice(caret)
    const tail = after.startsWith('}}') ? after.slice(2) : after
    const template = `{{${variable.name}}}`
    close()
    target.value = `${target.value.slice(0, start)}${template}${tail}`
    const at = start + template.length
    target.setSelectionRange(at, at)
    target.focus()
    target.dispatchEvent(new Event('input', { bubbles: true }))
  }

  root.addEventListener('input', (event) => {
    // Synthetic events (`pick()`, a programmatic write) must not open the list.
    if (!event.isTrusted || !eligible(event.target)) return
    openFor(event.target)
  })
  root.addEventListener('focusout', () => close())

  root.addEventListener('keydown', (event) => {
    if (!popover.isOpen() || event.target !== field) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      active = (active + (event.key === 'ArrowDown' ? 1 : shown.length - 1)) % shown.length
      render()
      popover.list.children[active]?.scrollIntoView({ block: 'nearest' })
    } else if (event.key === 'Enter' || event.key === 'Tab') {
      event.preventDefault()
      pick(shown[active])
    } else if (event.key === 'Escape') {
      // Otherwise Escape also closes the bottom sheet or dropdown hosting the field.
      event.preventDefault()
      event.stopPropagation()
      close()
    }
  })
}

function sourceLabel(variable) {
  if (variable.from === 'run') return t('tryit.varFromRun')
  if (variable.from) return t('scenario.uses.fromStep', { index: variable.from })
  return t('scenario.uses.fromEnv')
}

// The enum combobox already opens its own list on the same keystrokes.
function eligible(target) {
  if (target.getAttribute?.('role') === 'combobox') return false
  if (target instanceof HTMLTextAreaElement) return true
  return target instanceof HTMLInputElement && target.type === 'text'
}

function triggerAt(target) {
  const caret = target.selectionStart
  if (typeof caret !== 'number' || caret !== target.selectionEnd) return null
  const match = TRIGGER_RE.exec(target.value.slice(0, caret))
  return match ? { start: caret - match[0].length, prefix: match[1] } : null
}
