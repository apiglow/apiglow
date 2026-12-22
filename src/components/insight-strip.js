import { t } from '../i18n/index.js'
import { analyzeResponseHeaders } from '../openapi/insights.js'
import { conditionalRequest, followRequest } from '../openapi/request-builder.js'
import { hoverCopyButton } from './copy-button.js'
import { el, text } from './dom.js'
import { PANEL_BUTTON, copyIconButton, formatBytes } from './try-it/view-bits.js'

const CHIP_SHAPE = 'rounded-full px-2 py-0.5 text-[11px] font-mono'

const SURFACE = {
  panel: {
    row: 'flex flex-wrap items-center gap-1.5 px-3 py-1.5 border-b border-white/10',
    caption: 'text-white/60',
    chip: {
      neutral: `${CHIP_SHAPE} bg-white/10 text-white/70`,
      warning: `${CHIP_SHAPE} bg-amber-400/15 text-amber-300`,
      accent: `${CHIP_SHAPE} bg-violet-400/15 text-violet-300`,
    },
    action: PANEL_BUTTON,
    copy: (getText) => copyIconButton(getText),
  },
  page: {
    row: 'flex flex-wrap items-center gap-1.5',
    caption: 'text-quiet',
    chip: {
      neutral: 'badge badge-sm badge-ghost font-mono',
      warning: 'badge badge-sm badge-warning badge-soft font-mono',
      accent: 'badge badge-sm badge-accent badge-soft font-mono',
    },
    action: 'btn btn-xs btn-ghost',
    copy: (getText) => hoverCopyButton(getText, t('export.copy')),
  },
}

const FOLLOW_LABELS = { next: 'tryit.insights.followNext', prev: 'tryit.insights.followPrev' }

const CHIPS = {
  'rate-limit': rateLimitChip,
  'retry-after': retryAfterChip,
  deprecation: deprecationChip,
  pagination: paginationChips,
  correlation: correlationChip,
  validators: validatorChips,
}

const PROTOCOL_LABELS = {
  'http/1.0': 'HTTP/1.0',
  'http/1.1': 'HTTP/1.1',
  h2: 'HTTP/2',
  h2c: 'HTTP/2',
  h3: 'HTTP/3',
}

/**
 * @param {object} entry - a history entry, fresh or archived.
 * @param {object} options
 * @param {'panel'|'page'} options.surface - which background it lands on.
 * @param {boolean} options.live - true while the response is the current one: its
 *   deadlines are still ahead and tick. An archive's are spent, and render as the
 *   clock time they pointed at.
 * @param {((built: object) => void)|null} options.send - the pipeline the two
 *   actions go through. Without it, the chips render and nothing is clickable.
 * @returns {HTMLElement|null} null when the response says nothing worth a chip —
 *   which is the ordinary case on a third-party API (decision 2).
 */
export function insightStrip(entry, { surface = 'panel', live = false, send = null } = {}) {
  const response = entry?.response
  if (!response) return null
  const at = entry.timestamp
  const insights = analyzeResponseHeaders(response.headers, {
    status: response.status,
    method: entry.method,
    url: entry.request?.url ?? '',
    now: at,
  })
  const context = { skin: SURFACE[surface], live, at, entry, send }
  const built = insights.map((insight) => CHIPS[insight.kind](insight, context))
  const chips = [...built.flatMap((one) => one.chips), ...transferChips(entry.transfer, context)]
  if (!chips.length) return null
  const strip = el('div', context.skin.row, ...chips, ...built.flatMap((one) => one.actions))
  strip.dataset.insightStrip = surface
  return strip
}

function transferChips(transfer, context) {
  if (!transfer) return []
  const chips = []
  const protocol = PROTOCOL_LABELS[transfer.protocol?.toLowerCase()]
  if (protocol) chips.push(chip(context, 'neutral', protocol, []))
  const { encodedBodySize, decodedBodySize } = transfer
  if (decodedBodySize > encodedBodySize && encodedBodySize > 0) {
    chips.push(
      chip(context, 'neutral', t('tryit.insights.compressed'), [
        text(
          t('tryit.insights.compressedValue', {
            wire: formatBytes(encodedBodySize),
            decoded: formatBytes(decodedBodySize),
            ratio: (decodedBodySize / encodedBodySize).toFixed(1),
          }),
        ),
      ]),
    )
  }
  if (transfer.fromCache) {
    const node = chip(context, 'neutral', t('tryit.insights.fromCache'), [])
    node.title = t('tryit.insights.fromCacheTitle')
    chips.push(node)
  }
  return chips
}

function rateLimitChip({ limit, remaining, resetSeconds, low }, context) {
  const values = []
  if (remaining !== null) {
    values.push(
      text(
        limit === null
          ? t('tryit.insights.rateLimitLeft', { remaining })
          : t('tryit.insights.rateLimitLeftOf', { remaining, limit }),
      ),
    )
  }
  if (resetSeconds !== null) {
    values.push(
      deadline(resetSeconds, context, 'tryit.insights.resetsIn', 'tryit.insights.resetsAt'),
    )
  }
  return {
    chips: [chip(context, low ? 'warning' : 'neutral', t('tryit.insights.rateLimit'), values)],
    actions: [],
  }
}

function retryAfterChip({ seconds }, context) {
  const node = chip(context, 'warning', t('tryit.insights.retryAfter'), [
    deadline(seconds, context, 'tryit.insights.retryIn', 'tryit.insights.retryAt'),
  ])
  return { chips: [node], actions: [] }
}

function deprecationChip({ deprecated, sunsetDate }, context) {
  const label = deprecated ? t('tryit.insights.deprecated') : t('tryit.insights.sunsetAnnounced')
  const values = sunsetDate
    ? [text(t('tryit.insights.sunsetOn', { date: new Date(sunsetDate).toLocaleDateString() }))]
    : []
  return { chips: [chip(context, 'accent', label, values)], actions: [] }
}

function paginationChips({ links, followable }, context) {
  const node = chip(context, 'neutral', t('tryit.insights.pagination'), [
    text(links.map((link) => link.rel).join(' · ')),
  ])
  node.title = links.map((link) => `${link.rel}: ${link.url}`).join('\n')
  const buttons = followable
    ? links
        .filter((link) => FOLLOW_LABELS[link.rel])
        .map((link) =>
          actionButton(context, t(FOLLOW_LABELS[link.rel]), t('tryit.insights.followTitle'), () =>
            context.send(followRequest(context.entry, link.url)),
          ),
        )
    : []
  return { chips: [node], actions: buttons.filter(Boolean) }
}

function correlationChip({ name, value }, context) {
  const node = chip(context, 'neutral', name, [text(value)])
  return {
    chips: [
      el(
        'span',
        'group inline-flex items-center gap-1',
        node,
        context.skin.copy(() => value),
      ),
    ],
    actions: [],
  }
}

function validatorChips({ etag, lastModified, replayable }, context) {
  const node = etag
    ? chip(context, 'neutral', t('tryit.insights.etag'), [text(etag)])
    : chip(context, 'neutral', t('tryit.insights.lastModified'), [text(lastModified)])
  const button = replayable
    ? actionButton(
        context,
        t('tryit.insights.conditionalReplay'),
        t('tryit.insights.conditionalReplayTitle'),
        () => context.send(conditionalRequest(context.entry, { etag, lastModified })),
      )
    : null
  return { chips: [node], actions: button ? [button] : [] }
}

function chip(context, tone, label, values) {
  const caption = values.length
    ? el('span', context.skin.caption, text(`${label} `))
    : el('span', '', text(label))
  return el('span', context.skin.chip[tone], caption, ...values)
}

function actionButton(context, label, title, onClick) {
  if (!context.send) return null
  const button = el('button', context.skin.action, text(label))
  button.type = 'button'
  button.title = title
  button.addEventListener('click', onClick)
  return button
}

function deadline(seconds, { live, at }, inKey, atKey) {
  const targetAt = at + seconds * 1000
  if (!live) {
    return el('span', '', text(t(atKey, { time: new Date(targetAt).toLocaleTimeString() })))
  }
  return countdown(targetAt, (left) => t(inKey, { seconds: left }))
}

function countdown(targetAt, format) {
  const ticking = el('span', '')
  ticking.setAttribute('aria-hidden', 'true')
  const paint = () => {
    const left = Math.max(0, Math.round((targetAt - Date.now()) / 1000))
    ticking.textContent = format(left)
    return left
  }
  const atRender = paint()
  const timer = setInterval(() => {
    if (!ticking.isConnected || paint() === 0) clearInterval(timer)
  }, 1000)
  return el('span', '', el('span', 'sr-only', text(format(atRender))), ticking)
}
