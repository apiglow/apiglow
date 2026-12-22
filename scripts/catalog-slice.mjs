import { fileURLToPath } from 'node:url'

const CATALOG = fileURLToPath(new URL('../src/i18n/en.json', import.meta.url))
export const AUDIT_STRING = (key) => key.startsWith('audit.rule.')

export function catalogSlice(keep) {
  return {
    name: 'catalog-slice',
    enforce: 'pre',
    apply: 'build',
    transform(code, id) {
      if (id.split('?')[0] !== CATALOG) return null
      const entries = Object.entries(JSON.parse(code)).filter(([key]) => keep(key))
      return { code: JSON.stringify(Object.fromEntries(entries)), map: null }
    },
  }
}
