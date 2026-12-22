import { toMcpCommand, toMcpDeepLinks } from '../export/mcp.js'
import { t } from '../i18n/index.js'
import { writeClipboard, writeClipboardLater } from './copy-button.js'
import { el, icon, text } from './dom.js'
import { downloadText } from './download.js'
import { detailsDropdown } from './dropdown.js'
import { CHEVRON_SVG_SM, COPY_SVG, DOWNLOAD_SVG, SPARKLES_SVG, TERMINAL_SVG } from './icons.js'
import { confirmCopy, menuItem, menuLinkItem, menuTitle } from './menu-items.js'

function pendingItem(labelKey, svg, run, close) {
  return menuItem(labelKey, svg, async ({ btn, label }) => {
    btn.disabled = true
    label.replaceChildren(text(t('app.loading')))
    let copied = false
    try {
      copied = await run()
    } catch (err) {
      console.error('[api-doc]', err)
    }
    btn.disabled = false
    if (copied) return confirmCopy(label, labelKey, close)
    label.replaceChildren(text(t(labelKey)))
    close()
  })
}

function docsItems({ llmsTextExport, llmsFullExport }, close) {
  const download = (filename, load) => async () => {
    downloadText(filename, await load())
    return false
  }
  return [
    menuTitle('ai.docsSection'),
    pendingItem('ai.copyFull', COPY_SVG, () => writeClipboardLater(llmsFullExport), close),
    pendingItem('ai.copyIndex', COPY_SVG, () => writeClipboardLater(llmsTextExport), close),
    pendingItem(
      'doc.exportLlmsFull',
      DOWNLOAD_SVG,
      download('llms-full.txt', llmsFullExport),
      close,
    ),
    pendingItem('ai.downloadIndex', DOWNLOAD_SVG, download('llms.txt', llmsTextExport), close),
  ]
}

function agentItems(mcp, close) {
  if (!mcp?.specUrl) return []
  const { cursor, vscode } = toMcpDeepLinks(mcp)
  return [
    menuTitle('doc.agentSection'),
    menuItem('doc.copyMcpCommand', TERMINAL_SVG, async ({ label }) => {
      if (await writeClipboard(toMcpCommand(mcp).command)) {
        confirmCopy(label, 'doc.copyMcpCommand', close)
      }
    }),
    menuLinkItem('doc.addToCursor', cursor, close),
    menuLinkItem('doc.addToVsCode', vscode, close),
  ]
}

export function aiMenu({ llmsTextExport, llmsFullExport, mcp }) {
  const trigger = el(
    'summary',
    'btn btn-sm btn-ghost gap-1.5 font-normal max-lg:btn-square',
    icon(SPARKLES_SVG, 'shrink-0'),
    el('span', 'max-lg:hidden', text(t('ai.menu'))),
    icon(CHEVRON_SVG_SM, 'shrink-0 max-lg:hidden'),
  )
  trigger.setAttribute('aria-label', t('ai.menu'))
  trigger.title = t('ai.menu')
  const menu = el(
    'ul',
    'dropdown-content menu bg-base-100 rounded-box border border-base-300 shadow-sm z-50 w-72 p-1',
  )
  const { details, close } = detailsDropdown('dropdown-end', trigger, menu)
  details.dataset.aiMenu = ''
  details.addEventListener('toggle', () => {
    if (!details.open) return
    menu.replaceChildren(
      ...docsItems({ llmsTextExport, llmsFullExport }, close),
      ...agentItems(mcp(), close),
    )
  })
  return details
}
