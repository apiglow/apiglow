import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { CATEGORIES, SEVERITIES } from '../src/audit/constants.js'
import { RULES } from '../src/audit/rules/index.js'

const FIELDS = ['message', 'why', 'fix', 'label']

const EN = JSON.parse(readFileSync(new URL('../src/i18n/en.json', import.meta.url), 'utf8'))
const FR = JSON.parse(readFileSync(new URL('../i18n/fr.json', import.meta.url), 'utf8'))

const CATALOGS = [
  ['en', EN],
  ['fr', FR],
]

describe('audit i18n coverage', () => {
  for (const [language, catalog] of CATALOGS) {
    it(`carries every rule string in ${language}`, () => {
      const missing = RULES.flatMap((rule) =>
        FIELDS.map((field) => `audit.rule.${rule.id}.${field}`).filter((key) => !catalog[key]),
      )
      expect(missing).toEqual([])
    })

    it(`carries every category, severity and help string in ${language}`, () => {
      const keys = [
        ...CATEGORIES.flatMap((id) => [`audit.category.${id}`, `audit.help.category.${id}`]),
        ...SEVERITIES.flatMap((id) => [`audit.severity.${id}`, `audit.help.severity.${id}`]),
      ]
      expect(keys.filter((key) => !catalog[key])).toEqual([])
    })
  }

  it('ships no rule string without its rule', () => {
    const ids = new Set(RULES.map((rule) => rule.id))
    const orphans = Object.keys(EN)
      .filter((key) => key.startsWith('audit.rule.'))
      .filter((key) => !ids.has(key.slice('audit.rule.'.length).replace(/\.[^.]+$/, '')))
    expect(orphans).toEqual([])
  })
})
