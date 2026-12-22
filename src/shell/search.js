import { splitSections } from '../docs/sections.js'
import { buildSearchIndex } from '../search/index.js'
import { loadDocsPageTexts } from './docs.js'

async function docsSections(pages) {
  return (await loadDocsPageTexts(pages)).flatMap(({ page, text, format }) =>
    splitSections(text, format).map((section) => ({
      ...section,
      slug: page.slug,
      pageTitle: page.title,
    })),
  )
}

export function createSearchPalette({ model, pages, scenarios }) {
  const node = document.createElement('search-palette')
  let sections = []
  let indexed = false
  let stale = true
  const build = () => {
    node.index = buildSearchIndex(model, pages, scenarios(), sections)
    stale = false
  }
  const rebuild = () => {
    stale = true
  }
  const open = () => {
    if (!indexed) {
      indexed = true
      docsSections(pages).then((built) => {
        sections = built
        build()
      })
    }
    if (stale) build()
    node.open()
  }
  window.addEventListener('keydown', (event) => {
    if (
      (event.metaKey || event.ctrlKey) &&
      !event.altKey &&
      !event.shiftKey &&
      event.key.toLowerCase() === 'k'
    ) {
      event.preventDefault()
      open()
    }
  })
  return { node, rebuild, open }
}
