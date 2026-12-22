import { el } from './dom.js'

const FLIP_THRESHOLD_PX = 160

// The Popover API is newer than the oldest supported browsers (Chrome 111, Safari 16.4).
export const TOP_LAYER_SUPPORTED = typeof HTMLElement.prototype.showPopover === 'function'

export function anchoredList(extraClasses = '') {
  const list = el(
    'ul',
    `menu menu-sm flex-nowrap bg-base-100 rounded-box border border-base-300 shadow-lg overflow-y-auto ${extraClasses}`,
  )
  if (TOP_LAYER_SUPPORTED) list.popover = 'manual'
  else list.classList.add('z-50')
  list.setAttribute('role', 'listbox')
  list.style.position = 'fixed'
  list.style.margin = '0'

  let anchor = null
  let onOutside = null
  const isOpen = () => list.isConnected

  const place = () => {
    const rect = anchor.getBoundingClientRect()
    const below = window.innerHeight - rect.bottom - 8
    const above = rect.top - 8
    const flip = below < FLIP_THRESHOLD_PX && above > below
    list.style.width = `${rect.width}px`
    list.style.left = `${rect.left}px`
    list.style.maxHeight = `${Math.max(96, flip ? above : below)}px`
    list.style.top = flip ? 'auto' : `${rect.bottom + 4}px`
    list.style.bottom = flip ? `${window.innerHeight - rect.top + 4}px` : 'auto'
  }

  const onPointerDown = (event) => {
    if (!anchor?.contains(event.target) && !list.contains(event.target)) onOutside?.()
  }
  const onReflow = () => (anchor?.isConnected ? place() : onOutside?.())

  return {
    list,
    isOpen,
    place,
    open(element, outside) {
      anchor = element
      onOutside = outside
      if (isOpen()) {
        place()
        return
      }
      document.body.append(list)
      place()
      if (TOP_LAYER_SUPPORTED) list.showPopover()
      document.addEventListener('pointerdown', onPointerDown)
      window.addEventListener('scroll', onReflow, true)
      window.addEventListener('resize', onReflow)
    },
    close() {
      if (!isOpen()) return
      if (TOP_LAYER_SUPPORTED) list.hidePopover()
      list.remove()
      anchor = null
      onOutside = null
      document.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('scroll', onReflow, true)
      window.removeEventListener('resize', onReflow)
    },
  }
}
