import { t } from '../i18n/index.js'
import { writeClipboard } from './copy-button.js'
import { el, icon, text } from './dom.js'
import { detailsDropdown } from './dropdown.js'
import { CHEVRON_SVG, COPY_SVG, DOC_TEXT_SVG, EXTERNAL_SVG } from './icons.js'
import { openMarkdownSource } from './markdown-source-dialog.js'
import { confirmCopy, menuItem } from './menu-items.js'

// Sized for the ~8 KB URL limit of browsers and servers.
const LLM_PROMPT_MAX_CHARS = 6000

const ASSISTANTS = [
  ['doc.openInChatGPT', 'https://chatgpt.com/?q='],
  ['doc.openInClaude', 'https://claude.ai/new?q='],
]

function llmPrompt(markdown, promptKey) {
  const body =
    markdown.length > LLM_PROMPT_MAX_CHARS
      ? `${markdown.slice(0, LLM_PROMPT_MAX_CHARS)}\n\n…(truncated)`
      : markdown
  return `${t(promptKey)}\n\n${body}`
}

export function copyPageMenu({ markdown, title, filename, promptKey }) {
  const trigger = el(
    'summary',
    'btn btn-sm btn-ghost border border-base-300 gap-1.5 font-normal',
    icon(COPY_SVG, 'text-subtle'),
    el('span', '', text(t('doc.copyPage'))),
    icon(CHEVRON_SVG),
  )
  const menu = el(
    'ul',
    'dropdown-content menu bg-base-100 rounded-box border border-base-300 shadow-sm z-10 w-64 p-1',
  )
  const { details, close } = detailsDropdown('dropdown-end shrink-0', trigger, menu)

  const openIn = (prefix) => () => {
    window.open(prefix + encodeURIComponent(llmPrompt(markdown(), promptKey)), '_blank', 'noopener')
    close()
  }
  menu.append(
    menuItem('doc.copyPageMarkdown', COPY_SVG, async ({ label }) => {
      if (await writeClipboard(markdown())) confirmCopy(label, 'doc.copyPageMarkdown', close)
    }),
    menuItem('doc.viewMarkdown', DOC_TEXT_SVG, () => {
      close()
      openMarkdownSource(markdown(), { title, filename })
    }),
    ...ASSISTANTS.map(([key, prefix]) => menuItem(key, EXTERNAL_SVG, openIn(prefix))),
  )
  return details
}
