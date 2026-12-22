import { headline, read, section, walk } from './lib.mjs'

const en = JSON.parse(read('src/i18n/en.json'))
const fr = JSON.parse(read('i18n/fr.json'))

const enKeys = Object.keys(en)
const missing = enKeys.filter((k) => !(k in fr))
const extra = Object.keys(fr).filter((k) => !(k in en))

// Search for the quoted key, never extract string literals: one apostrophe in a comment would
// re-pair every quote after it.
const blob = walk('src').map(read).join('\n')

const families = [...blob.matchAll(/\bt\(\s*`([^`]*)`/g)].map((m) => {
  const pattern = m[1]
    .split(/\$\{[^}]*\}/)
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('[\\w.-]+')
  return new RegExp(`^${pattern}$`)
})

const quoted = (key) =>
  blob.includes(`'${key}'`) || blob.includes(`"${key}"`) || blob.includes(`\`${key}\``)

const unreached = enKeys.filter((key) => !quoted(key) && !families.some((re) => re.test(key)))

headline(
  'dead i18n keys',
  unreached.length,
  `of ${enKeys.length} keys — fr: ${Object.keys(fr).length}, ${missing.length} missing, ${extra.length} extra`,
)
section('unreached from src/', unreached)
section('missing from i18n/fr.json', missing)
section('in i18n/fr.json but not in en.json', extra)
