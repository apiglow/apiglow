import { MCP_BRIDGES, toMcpCommand, toMcpConfigJson, toMcpDeepLinks } from '../export/mcp.js'
import { t } from '../i18n/index.js'
import { copyTextButton } from './copy-button.js'
import { el, externalLink, selectField, text } from './dom.js'
import { highlightSource } from './markdown.js'
import {
  setWarnings,
  takeAwayDownload,
  takeAwayPanel,
  takeAwaySource,
  warningList,
} from './take-away-panel.js'

const WARNING_KEYS = {
  noBaseUrl: 'mcp.warn.noBaseUrl',
  authPlaceholder: 'mcp.warn.authPlaceholder',
  authUnsupported: 'mcp.warn.authUnsupported',
  overlaysIgnored: 'mcp.warn.overlaysIgnored',
  overlaysLocal: 'mcp.warn.overlaysLocal',
  hidden: 'mcp.warn.hidden',
}

export function mcpCard({
  title,
  specUrl,
  baseUrl,
  securitySchemes = [],
  overlayUrls = [],
  localOverlays = false,
  hiddenOperations = 0,
  state = {},
  onState = () => {},
}) {
  if (!specUrl) return null

  const bridgeField = selectField({
    id: 'mcp-bridge-select',
    label: t('mcp.bridge'),
    options: MCP_BRIDGES.map((bridge) => ({ value: bridge.id, label: bridge.package })),
    value: state.bridgeId ?? MCP_BRIDGES[0].id,
    onChange: (value) => {
      onState({ bridgeId: value })
      refresh()
    },
  })

  const docsLink = externalLink('link link-hover text-xs text-subtle', MCP_BRIDGES[0].docs)
  const warnings = warningList()
  let json = ''
  const block = takeAwaySource(() => json, t('mcp.copy'), 'block')
  const download = takeAwayDownload(t('mcp.download'), () => ({
    filename: 'mcp.json',
    content: json,
  }))

  let command = ''
  const copyCommand = copyTextButton({
    classes: 'btn btn-sm',
    label: t('mcp.copyCommand'),
    getText: () => command,
  })
  const cursorLink = el('a', 'btn btn-sm', text(t('mcp.addToCursor')))
  const vscodeLink = el('a', 'btn btn-sm', text(t('mcp.addToVsCode')))

  const refresh = () => {
    const bridge = MCP_BRIDGES.find((b) => b.id === bridgeField.select.value) ?? MCP_BRIDGES[0]
    const options = {
      title,
      specUrl,
      baseUrl,
      securitySchemes,
      overlayUrls,
      localOverlays,
      hiddenOperations,
      bridgeId: bridge.id,
    }
    const result = toMcpConfigJson(options)
    json = result.json
    command = toMcpCommand(options).command
    const links = toMcpDeepLinks(options)
    cursorLink.href = links.cursor
    vscodeLink.href = links.vscode
    block.code.innerHTML = highlightSource(json, 'json')
    docsLink.href = bridge.docs
    docsLink.replaceChildren(text(t('mcp.docs', { bridge: bridge.package })))
    setWarnings(
      warnings,
      result.warnings.map((warning) => t(WARNING_KEYS[warning])),
    )
  }
  refresh()

  return takeAwayPanel(
    { title: t('mcp.title'), intro: t('mcp.intro'), state, onState },
    el('div', 'flex flex-col gap-1', bridgeField.node, docsLink),
    warnings,
    block.node,
    el('div', 'flex flex-wrap items-center gap-2', download, copyCommand, cursorLink, vscodeLink),
    el('p', 'text-xs text-subtle', text(t('mcp.note'))),
  )
}
