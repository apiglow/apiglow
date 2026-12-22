import { publishableUrl } from '../env/interpolate.js'
import { llmsFullExporter, llmsTextExporter } from './exports.js'
import { specDownloadNotes, specSourceDownload } from './views.js'

export function createSpecExports({
  model,
  pages,
  outline,
  scenarios,
  ops,
  fetchText,
  envStore,
  fallbackBaseUrl,
  activeSpec,
  schemaUrl,
  pageUrl,
  overlays,
  specOverlays = [],
}) {
  const exportBaseUrl = () => {
    const env = envStore.selected()
    return (
      (env?.baseUrl && publishableUrl(env.baseUrl, envStore.variablesOf(env))) || fallbackBaseUrl
    )
  }

  const publicSpecUrl = activeSpec.url ? schemaUrl : ''

  const llmsFullExport = llmsFullExporter({
    model,
    pages,
    scenarios,
    ops,
    fetchText,
    baseUrl: exportBaseUrl,
    specUrl: publicSpecUrl,
  })

  const overlayCount = overlays?.actions ? overlays.count : 0

  const llmsTextExport = llmsTextExporter({
    model,
    outline,
    docsUrl: pageUrl,
    specUrl: publicSpecUrl,
    baseUrl: exportBaseUrl,
    overlays: overlayCount,
    scenarios,
    ops,
    fetchText,
  })

  const overlayUrls = specOverlays
    .filter((entry) => typeof entry === 'string')
    .map((url) => new URL(url, window.location.href).href)

  const localOverlays = overlayCount > overlayUrls.length

  const mcpContext = () => ({
    title: model.info.title,
    specUrl: publicSpecUrl,
    baseUrl: exportBaseUrl(),
    securitySchemes: model.securitySchemes,
    overlayUrls,
    localOverlays,
    hiddenOperations: model.hiddenOperations ?? 0,
  })

  const specDownload = {
    ...specSourceDownload(activeSpec, schemaUrl),
    notes: specDownloadNotes(model, overlays),
  }

  return { llmsFullExport, llmsTextExport, mcpContext, specDownload, exportBaseUrl }
}
