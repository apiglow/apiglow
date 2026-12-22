export function el(tag, className = '', ...children) {
  const node = document.createElement(tag)
  if (className) node.className = className
  node.append(...children.filter(Boolean))
  return node
}

export function text(value) {
  return document.createTextNode(String(value))
}

const TOOLTIP_MAX_CHARS = 300

export function tooltipText(description) {
  const flat = String(description ?? '')
    .replace(/\s+/g, ' ')
    .trim()
  if (!flat) return null
  return flat.length > TOOLTIP_MAX_CHARS ? `${flat.slice(0, TOOLTIP_MAX_CHARS)}…` : flat
}

export function externalLink(className, url, ...children) {
  const anchor = el('a', className, ...children)
  anchor.href = url
  anchor.target = '_blank'
  anchor.rel = 'noopener noreferrer'
  return anchor
}

export function icon(svg, className = '') {
  const span = el('span', className)
  span.innerHTML = svg
  span.setAttribute('aria-hidden', 'true')
  return span
}

export function iconButton(classes, svg, label) {
  const btn = el('button', classes)
  btn.type = 'button'
  btn.innerHTML = svg
  btn.setAttribute('aria-label', label)
  btn.title = label
  return btn
}

export function labeled(label, field) {
  return el('label', 'floating-label', field, el('span', '', text(label)))
}

export function selectField({ id, label, options, value, onChange }) {
  const select = el('select', 'select select-sm w-full max-w-xs')
  select.id = id
  for (const option of options) {
    const node = el('option', '', text(option.label))
    node.value = option.value
    select.append(node)
  }
  select.value = value
  select.addEventListener('change', () => onChange(select.value))
  const caption = el('label', 'text-sm text-subtle', text(label))
  caption.htmlFor = id
  return { node: el('div', 'flex flex-col gap-1', caption, select), select }
}

export function textInput(value, onCommit, className, { event = 'change' } = {}) {
  const input = el('input', className)
  input.type = 'text'
  input.value = value ?? ''
  input.addEventListener(event, () => onCommit(input.value))
  return input
}

export function checkbox(checked, onToggle) {
  const box = el('input', 'checkbox')
  box.type = 'checkbox'
  box.checked = checked === true
  box.addEventListener('change', () => onToggle(box.checked))
  return box
}

export function keepPlace(root, render) {
  const find = (attribute, key) =>
    [...root.querySelectorAll(`[${attribute}]`)].find(
      (node) => node.getAttribute(attribute) === key,
    )
  const scrolled = [...root.querySelectorAll('[data-keep-scroll]')]
    .filter((node) => node.scrollTop || node.scrollLeft)
    .map((node) => [node.dataset.keepScroll, node.scrollTop, node.scrollLeft])
  const focused = root.contains(document.activeElement)
    ? (document.activeElement.closest('[data-keep-focus]')?.dataset.keepFocus ?? null)
    : null
  render()
  for (const [key, top, left] of scrolled) {
    const node = find('data-keep-scroll', key)
    if (!node) continue
    node.scrollTop = top
    node.scrollLeft = left
  }
  if (focused) find('data-keep-focus', focused)?.focus({ preventScroll: true })
}

// Waits for the next frame: right after `replaceChildren`, Firefox still has the old scroll
// height and the scroll does nothing.
export function scrollToAnchor(root, anchor) {
  if (!anchor) return
  // Success must hold for two frames: before the stylesheet applies, the window scrolls instead
  // of the column, then snaps back.
  let attempts = 30
  let settled = false
  const tick = () => {
    if (!root.isConnected) return
    const target = root.querySelector(`#${CSS.escape(anchor)}`)
    if (target) {
      const box = target.getBoundingClientRect()
      if (box.bottom > 0 && box.top >= 0 && box.top < window.innerHeight) {
        if (settled) return
        settled = true
      } else {
        settled = false
        target.scrollIntoView({ block: 'start' })
      }
    }
    attempts -= 1
    if (attempts > 0) requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
}
