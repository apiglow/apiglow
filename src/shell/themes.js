import { el } from '../components/dom.js'
import {
  baseThemesOf,
  PROBE_PROPERTIES,
  renderCustomThemesCss,
  validateCustomThemes,
} from '../theming/custom-themes.js'

function probeBaseThemes(names) {
  const values = {}
  if (!names.length) return values
  const probe = el('div', 'hidden')
  document.body.append(probe)
  for (const name of names) {
    probe.dataset.theme = name
    const computed = getComputedStyle(probe)
    values[name] = Object.fromEntries(
      PROBE_PROPERTIES.map((property) => [property, computed.getPropertyValue(property)]),
    )
  }
  probe.remove()
  return values
}

export function injectCustomThemes(definitions, available, cssLink) {
  const { themes, warnings } = validateCustomThemes(definitions, { available })
  for (const warning of warnings) console.warn('[api-doc]', warning)
  if (!themes.length) return
  const style = document.createElement('style')
  style.dataset.apidocCustomThemes = ''
  document.head.append(style)
  const bases = baseThemesOf(themes)
  const fill = () => {
    style.textContent = renderCustomThemesCss(themes, probeBaseThemes(bases))
  }
  if (!cssLink || !bases.length) {
    fill()
    return
  }
  style.textContent = renderCustomThemesCss(themes.filter((theme) => !theme.extends))
  cssLink.addEventListener('load', fill, { once: true })
  cssLink.addEventListener('error', fill, { once: true })
}
