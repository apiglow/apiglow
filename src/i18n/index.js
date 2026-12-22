// scripts/bake.mjs loads this in plain Node, which refuses a JSON import without its type.
import en from './en.json' with { type: 'json' }

let english = en
let active = english
let current = 'en'

export function t(key, params = {}) {
  const str = active[key] ?? english[key] ?? key
  return str.replace(/\{(\w+)\}/g, (match, name) => params[name] ?? match)
}

export function currentLanguage() {
  return current
}

export function useDictionary(code, dict) {
  active = dict ? { ...english, ...dict } : english
  current = dict ? code : 'en'
}

export function extendEnglish(strings) {
  const extended = { ...english, ...strings }
  active = active === english ? extended : { ...strings, ...active }
  english = extended
}

export async function setLanguage(code) {
  if (!code || code === 'en') {
    useDictionary('en', null)
    return true
  }
  try {
    const response = await fetch(languageFileUrl(code))
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    useDictionary(code, await response.json())
    return true
  } catch (err) {
    console.error(`[api-doc] Failed to load language "${code}", falling back to English:`, err)
    useDictionary('en', null)
    return false
  }
}

function languageFileUrl(code) {
  const base = import.meta.env.DEV
    ? new URL('/i18n/', window.location.origin)
    : new URL(/* @vite-ignore */ './i18n/', import.meta.url)
  return new URL(`${encodeURIComponent(code)}.json`, base).href
}
