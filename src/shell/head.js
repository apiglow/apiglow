import { docsPageBody } from '../export/docs-page-markdown.js'
import { t } from '../i18n/index.js'

const MAX_DESCRIPTION = 160

const JSON_LD_ID = 'apidoc-jsonld'

function oneLine(value) {
  return String(value ?? '')
    .replaceAll(/\s+/g, ' ')
    .trim()
}

function plainText(source) {
  return oneLine(
    String(source ?? '')
      .replaceAll(/```[\s\S]*?```/g, ' ')
      .replaceAll(/`([^`]*)`/g, '$1')
      .replaceAll(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replaceAll(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replaceAll(/<[^>]+>/g, ' ')
      .replaceAll(/^[^\S\n]{0,3}#{1,6}[^\S\n]+/gm, '')
      .replaceAll(/^[^\S\n]{0,3}>[^\S\n]?/gm, '')
      .replaceAll(/^[^\S\n]{0,3}[-*+][^\S\n]+/gm, '')
      .replaceAll(/[*_~]/g, ''),
  )
}

function firstSentence(source) {
  const plain = plainText(source)
  const match = /^.*?[.!?](?=\s+[A-Z0-9“"'(])/s.exec(plain)
  return match ? match[0] : plain
}

function leadParagraph(source) {
  for (const block of String(source ?? '').split(/\n\s*\n/)) {
    const trimmed = block.trim()
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('```')) continue
    const plain = plainText(trimmed)
    if (plain) return plain
  }
  return ''
}

function clamp(text) {
  if (text.length <= MAX_DESCRIPTION) return text
  const cut = text.slice(0, MAX_DESCRIPTION - 1)
  const space = cut.lastIndexOf(' ')
  return `${(space > 0 ? cut.slice(0, space) : cut).replace(/[\s,;:.]+$/, '')}…`
}

function viewName(view) {
  switch (view?.type) {
    case 'op':
      return view.op
        ? oneLine(view.op.summary) || `${view.op.method.toUpperCase()} ${view.op.path}`
        : ''
    case 'page':
      return view.page ? oneLine(view.page.title) : ''
    case 'audit':
      return t('audit.title')
    case 'overview':
      return t('nav.overview')
    case 'first-call':
      return t('firstCall.title')
    case 'scenario':
      return oneLine(view.title || view.scenario?.name) || t('nav.scenariosSection')
    case 'scenario-import':
      return t('nav.scenariosSection')
    default:
      return ''
  }
}

function viewDescription(view, info) {
  const documentLevel = () => plainText(info.summary) || firstSentence(info.description)
  if (view?.type === 'op' && view.op) {
    return firstSentence(view.op.description) || plainText(view.op.summary) || documentLevel()
  }
  if (view?.type === 'page' && view.page) {
    return (view.text ? leadParagraph(docsPageBody(view.text, view.format)) : '') || documentLevel()
  }
  if (view?.type === 'scenario' && view.scenario) {
    return firstSentence(view.scenario.description) || documentLevel()
  }
  return documentLevel()
}

function viewJsonLd(view, info, { name, description }) {
  const apiTitle = oneLine(info.title)
  const described = description ? { description } : {}
  if (view?.type === 'op' && view.op) {
    return {
      '@context': 'https://schema.org',
      '@type': 'APIReference',
      name,
      ...described,
      identifier: view.op.id,
      ...(info.version ? { assemblyVersion: oneLine(info.version) } : {}),
      ...(apiTitle ? { isPartOf: { '@type': 'WebAPI', name: apiTitle } } : {}),
    }
  }
  if ((view?.type === 'page' && view.page) || (view?.type === 'scenario' && view.scenario)) {
    return {
      '@context': 'https://schema.org',
      '@type': 'TechArticle',
      headline: name,
      ...described,
      ...(apiTitle ? { isPartOf: { '@type': 'WebSite', name: apiTitle } } : {}),
    }
  }
  if ((view?.type === null || view?.type === undefined || view?.type === 'overview') && apiTitle) {
    return { '@context': 'https://schema.org', '@type': 'WebSite', name: apiTitle, ...described }
  }
  return null
}

export function headFor(view, model) {
  const info = model?.info ?? {}
  const apiTitle = oneLine(info.title)
  const name = viewName(view)
  const description = clamp(viewDescription(view, info))
  return {
    title: [name, name === apiTitle ? '' : apiTitle].filter(Boolean).join(' — '),
    description,
    jsonLd: viewJsonLd(view, info, { name: name || apiTitle, description }),
  }
}

function setDescription(content) {
  let tag = document.head.querySelector('meta[name="description"]')
  if (!content) {
    if (tag?.dataset.apidoc) tag.remove()
    return
  }
  if (!tag) {
    tag = document.createElement('meta')
    tag.name = 'description'
    document.head.append(tag)
  }
  tag.dataset.apidoc = 'head'
  tag.content = content
}

function setJsonLd(data) {
  const existing = document.getElementById(JSON_LD_ID)
  if (!data) {
    existing?.remove()
    return
  }
  const script = existing ?? document.createElement('script')
  if (!existing) {
    script.id = JSON_LD_ID
    script.type = 'application/ld+json'
    document.head.append(script)
  }
  // Stops a `</script>` in a schema description from closing this element once the page is
  // serialized.
  script.textContent = JSON.stringify(data).replaceAll('<', '\\u003c')
}

export function applyNoIndex() {
  const tag = document.createElement('meta')
  tag.name = 'robots'
  tag.content = 'noindex'
  document.head.append(tag)
}

export function applyHead({ title, description, jsonLd }) {
  if (title) document.title = title
  setDescription(description)
  setJsonLd(jsonLd)
}
