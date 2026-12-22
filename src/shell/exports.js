import { docsPageBody } from '../export/docs-page-markdown.js'
import { toLlmsFullText } from '../export/llms-full.js'
import { toLlmsText } from '../export/llms.js'
import { publishedScenarios } from '../scenarios/loader.js'
import { loadDocsPageTexts } from './docs.js'

async function exportedScenarios({ scenarios = [], ops = [], fetchText }) {
  const published = await publishedScenarios(scenarios, { ops, fetchText })
  return published.map((entry) => ({
    ...entry,
    recipeUrl: entry.arazzo ? entry.url : '',
  }))
}

export function llmsFullExporter({
  model,
  pages,
  scenarios,
  ops,
  fetchText,
  baseUrl,
  specUrl = '',
}) {
  return async () => {
    const [texts, workflows] = await Promise.all([
      loadDocsPageTexts(pages),
      exportedScenarios({ scenarios, ops, fetchText }),
    ])
    const contents = texts.map(({ page, text, format }) => ({
      slug: page.slug,
      title: page.title,
      content: docsPageBody(text, format),
    }))
    return toLlmsFullText(model, {
      baseUrl: baseUrl(),
      pages: contents,
      scenarios: workflows,
      specUrl,
    })
  }
}

export function llmsTextExporter({
  model,
  outline,
  docsUrl,
  specUrl,
  baseUrl,
  overlays = 0,
  scenarios,
  ops,
  fetchText,
}) {
  return async () =>
    toLlmsText(model, {
      docsUrl,
      baseUrl: baseUrl(),
      specUrl,
      outline,
      overlays,
      scenarios: await exportedScenarios({ scenarios, ops, fetchText }),
    })
}
