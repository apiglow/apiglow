import { el } from './dom.js'

// `<details>`, not daisyUI's focusable div: iOS Safari gives no focus to a tapped non-form
// element, so the list would never open.
export function detailsDropdown(classes, summary, content) {
  const details = el('details', `dropdown ${classes}`, summary, content)
  const close = () => {
    details.open = false
  }
  const detach = () => {
    document.removeEventListener('pointerdown', onPointerDown)
    document.removeEventListener('keydown', onKeyDown)
  }
  const onPointerDown = (event) => {
    if (!details.isConnected) return detach()
    if (!details.contains(event.target)) close()
  }
  const onKeyDown = (event) => {
    if (!details.isConnected) return detach()
    if (event.key === 'Escape') close()
  }
  details.addEventListener('toggle', () => {
    if (!details.open) return detach()
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
  })
  return { details, close }
}
