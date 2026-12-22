import { t } from '../i18n/index.js'

export function envForWrite(envStore) {
  const env = envStore.selected()
  if (env || !envStore.writable) return env
  return envStore.create({ name: t('env.defaultName', { n: envStore.list().length + 1 }) })
}
