import { t } from '../i18n/index.js'
import { copyTextButton } from './copy-button.js'
import { SETUP_CAPS } from '../env/setup-link.js'
import { setupLinkHash } from '../router.js'
import { el, text } from './dom.js'

export function setupLinkOutput() {
  const field = el('input', 'input input-sm font-mono grow')
  field.readOnly = true
  field.dataset.setupLink = ''
  field.setAttribute('aria-label', t('envSetup.share.linkLabel'))
  const copy = copyLinkButton(field)
  const lengthLine = el('p', 'text-xs text-subtle')
  const warning = el(
    'div',
    'alert alert-warning alert-soft text-xs py-2',
    el('span', '', text(t('envSetup.share.secretWarning'))),
  )
  warning.setAttribute('role', 'note')
  warning.dataset.setupSecretWarning = ''

  const update = (encoded, { sharesSecret = false } = {}) => {
    warning.classList.toggle('hidden', !sharesSecret)
    copy.disabled = !encoded
    if (!encoded) {
      field.value = ''
      lengthLine.replaceChildren()
      return
    }
    const url = new URL(window.location.href)
    url.hash = setupLinkHash(encoded)
    field.value = url.href
    lengthLine.replaceChildren(text(t('envSetup.share.length', { count: url.href.length })))
    if (url.href.length > SETUP_CAPS.urlWarnChars)
      lengthLine.append(el('span', 'text-warning ms-1', text(t('envSetup.share.tooLong'))))
  }

  return {
    node: el(
      'div',
      'flex flex-col gap-3',
      warning,
      el('div', 'flex items-center gap-2', field, copy),
      lengthLine,
    ),
    update,
  }
}

function copyLinkButton(linkInput) {
  const btn = copyTextButton({
    classes: 'btn btn-sm btn-primary',
    label: t('envSetup.share.copy'),
    getText: () => linkInput.value,
    copiedLabel: t('envSetup.share.copied'),
  })
  btn.dataset.setupCopy = ''
  return btn
}
