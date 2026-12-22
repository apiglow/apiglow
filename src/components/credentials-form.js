import { t } from '../i18n/index.js'
import { credentialFields } from '../openapi/auth.js'
import { credentialLabel } from './auth-labels.js'
import { el, text } from './dom.js'

export function credentialsForm({ scheme, envStore, save, variables }) {
  const wrap = el('div', 'flex flex-col gap-2')
  wrap.append(...credentialFields(scheme).map((field) => row(field, envStore, save, variables)))
  if (variables.host.hasProvider) wrap.append(refreshButton(scheme, variables.host))
  return wrap
}

function refreshButton(scheme, host) {
  const label = text(t('tryit.credHostRefresh'))
  const button = el('button', 'btn btn-ghost btn-xs self-start', label)
  button.type = 'button'
  button.dataset.credHostRefresh = scheme.name
  button.addEventListener('click', async () => {
    button.disabled = true
    button.replaceChildren(el('span', 'loading loading-spinner loading-xs'), label)
    try {
      await host.request('manual', scheme.name)
    } finally {
      button.disabled = false
      button.replaceChildren(label)
    }
  })
  return button
}

function row(field, envStore, save, variables) {
  const stored = () => envStore.variablesOf()[field.name]
  const variable = stored()
  const masked = variable ? variable.sensitive === true : field.sensitive
  const missing = el('span', 'badge badge-soft badge-error badge-xs', text(t('tryit.credMissing')))
  // `covers`, not `sourceOf`: the field may be cleared later, and `sourceOf` answers 'env' while
  // it is still filled.
  const fromHost = variables.host.covers(field.name)
    ? el('span', 'badge badge-info badge-soft badge-xs', text(t('tryit.credFromHost')))
    : null
  const labelLine = el(
    'div',
    'flex items-baseline gap-2 text-xs min-w-0',
    el('span', 'text-subtle shrink-0', text(credentialLabel(field.kind))),
    el('code', 'font-mono text-faint truncate', text(`{{${field.name}}}`)),
  )
  const syncMissing = (value) => {
    if (value) {
      missing.remove()
      fromHost?.remove()
    } else labelLine.append(fromHost ?? missing)
  }

  const input = el('input', 'grow font-mono')
  input.dataset.credVar = field.name
  input.type = masked ? 'password' : 'text'
  input.value = variable?.value ?? ''
  input.autocomplete = 'off'
  input.spellcheck = false
  input.disabled = !envStore.writable
  input.addEventListener('change', () => {
    const value = input.value
    if (value === (stored()?.value ?? '')) return
    syncMissing(value)
    save(field.name, value, { sensitive: field.sensitive })
  })
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      input.blur()
    }
  })

  const box = el('label', 'input input-xs font-mono w-full', input)
  if (masked) {
    const eye = el('button', 'btn btn-ghost btn-xs px-1', text('👁'))
    eye.type = 'button'
    eye.title = t('env.reveal')
    eye.setAttribute('aria-label', t('env.reveal'))
    eye.addEventListener('click', () => {
      input.type = input.type === 'password' ? 'text' : 'password'
    })
    box.append(eye)
  }

  syncMissing(variable?.value ?? '')
  return el('div', 'flex flex-col gap-1', labelLine, box)
}
