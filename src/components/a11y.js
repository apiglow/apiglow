import { el, text } from './dom.js'

// Created empty, once: a live region inserted with its text already inside is not announced.
let region = null
let pending = 0

function liveRegion() {
  if (region?.isConnected) return region
  region = el('span', 'sr-only')
  region.setAttribute('role', 'status')
  region.setAttribute('aria-live', 'polite')
  region.dataset.liveRegion = ''
  document.body.append(region)
  return region
}

const ANNOUNCE_DELAY_MS = 60

export function announce(message) {
  if (!message) return
  const node = liveRegion()
  // Cleared now, written in a later task: repeating the same text, or clearing in the same task,
  // is not a mutation and stays silent.
  clearTimeout(pending)
  node.textContent = ''
  pending = setTimeout(() => {
    node.textContent = message
  }, ANNOUNCE_DELAY_MS)
}

// A modal `<dialog>` makes the rest of the document inert, and an inert live region is never
// announced.
function parkLiveRegion() {
  const open = [...document.querySelectorAll('dialog[open]')]
  ;(open.at(-1) ?? document.body).append(liveRegion())
}

export function openModal(dialog, { focus = null } = {}) {
  if (!dialog || dialog.open) return
  const invoker = document.activeElement
  dialog.addEventListener(
    'close',
    () => {
      const target = invoker?.isConnected ? invoker : null
      target?.focus?.()
      parkLiveRegion()
    },
    { once: true },
  )
  // `autofocus` as well as `focus()`: WebKit runs the dialog focusing steps after `showModal()`
  // returns and takes the focus back.
  if (focus) {
    for (const previous of dialog.querySelectorAll('[autofocus]')) previous.autofocus = false
    focus.autofocus = true
  }
  dialog.showModal()
  parkLiveRegion()
  focus?.focus?.()
}

export function modalDismiss({ backdropLabel, closeLabel }) {
  if (!backdropLabel || !closeLabel) throw new Error('modalDismiss: both labels are required')
  const backdrop = el('form', 'modal-backdrop', el('button', '', text(backdropLabel)))
  backdrop.method = 'dialog'
  const button = el('button', 'btn btn-sm btn-circle btn-ghost absolute right-2 top-2', text('✕'))
  button.setAttribute('aria-label', closeLabel)
  const dismiss = el('form', '', button)
  dismiss.method = 'dialog'
  return { backdrop, dismiss }
}

// WebKit, unlike Chromium and Firefox, does not make a scrollable box a tab stop by itself.
export function scrollBlock(node, label) {
  node.classList.add('api-scrollport')
  node.tabIndex = 0
  node.setAttribute('role', 'group')
  node.setAttribute('aria-label', label)
  return node
}

const TAB_DELTA = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 1, ArrowUp: -1 }

export function wireTablist(tablist, tabs, onSelect) {
  const activate = (index) => {
    tabs.forEach((tab, i) => {
      tab.setAttribute('aria-selected', String(i === index))
      tab.tabIndex = i === index ? 0 : -1
    })
  }
  tabs.forEach((tab, i) => {
    tab.setAttribute('role', 'tab')
    tab.tabIndex = i === 0 ? 0 : -1
    tab.addEventListener('click', () => onSelect(i))
  })
  tablist.addEventListener('keydown', (event) => {
    const current = tabs.indexOf(event.target)
    if (current < 0) return
    const delta = TAB_DELTA[event.key]
    const next =
      delta !== undefined
        ? (current + delta + tabs.length) % tabs.length
        : event.key === 'Home'
          ? 0
          : event.key === 'End'
            ? tabs.length - 1
            : -1
    if (next < 0) return
    event.preventDefault()
    onSelect(next)
    tabs[next].focus()
  })
  return activate
}

let seq = 0
export function linkTabPanel(tabs, panel) {
  const id = `apidoc-tabpanel-${++seq}`
  panel.id = id
  panel.setAttribute('role', 'tabpanel')
  for (const tab of tabs) tab.setAttribute('aria-controls', id)
}
