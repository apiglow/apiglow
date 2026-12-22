import { announce } from '../components/a11y.js'
import { applySetupPlan, decodeSetupLink, planSetup } from '../env/setup-link.js'
import { t } from '../i18n/index.js'
import { setupLinkHash } from '../router.js'

export function createSetupLinks({ envStore, specId, multiSpec, mount, notify }) {
  let setupDialog = null
  const showSetupLink = (setupPayload) => {
    if (envStore.locked) {
      notify('error', t('envSetup.locked'))
      return
    }
    const link = decodeSetupLink(setupPayload)
    if (!link) {
      notify('error', t('envSetup.invalid'))
      return
    }
    if (link.spec && link.spec !== specId) {
      notify('error', t('envSetup.wrongSpec', { link: link.spec, active: specId }))
      return
    }
    const match = envStore.list().find((e) => e.name === link.env.name) ?? null
    const plan = planSetup(link, { env: match })
    setupDialog ??= mount(document.createElement('env-setup-dialog'))
    setupDialog.onApply = () => {
      applySetupPlan(plan, { envStore, env: match })
      const message = t('envSetup.applied', { name: plan.name })
      notify('success', message)
      announce(message)
    }
    setupDialog.open(plan)
  }
  const previewSetupLink = (payload) => queueMicrotask(() => showSetupLink(payload))

  let setupBuilder = null
  const openSetupBuilder = () => {
    if (!setupBuilder) {
      setupBuilder = mount(document.createElement('env-setup-builder'))
      setupBuilder.specId = multiSpec ? specId : null
      setupBuilder.onPreview = (encoded) => {
        window.location.hash = setupLinkHash(encoded)
      }
    }
    setupBuilder.open()
  }

  let shareDialog = null
  const openShareDialog = (env) => {
    if (!shareDialog) {
      shareDialog = mount(document.createElement('env-share-dialog'))
      shareDialog.specId = multiSpec ? specId : null
    }
    shareDialog.open(env)
  }

  return { previewSetupLink, openSetupBuilder, openShareDialog }
}
