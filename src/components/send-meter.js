import { announce } from './a11y.js'
import { el, text } from './dom.js'
import { t } from '../i18n/index.js'
import { formatBytes } from './try-it/view-bits.js'

const SWEEP_MS = 120
const SEAL_MS = 50
const RETURN_MS = 100

const OUT_HOLD = 85

const BYTE_DRIVEN_MIN = 64 * 1024

const reduceMotion = () =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

export function createSendMeter({ onSettled } = {}) {
  const beamOut = el('div', 'api-send-beam api-send-beam-out')
  const beamIn = el('div', 'api-send-beam api-send-beam-in')
  const spark = el('div', 'api-send-spark')
  const rail = el('div', 'api-send-rail', beamOut, beamIn, spark)

  const phases = el(
    'div',
    'api-send-phases flex items-baseline gap-1.5 min-w-0 overflow-hidden whitespace-nowrap',
  )
  const total = el('div', 'api-send-total shrink-0 font-semibold')
  const stats = el('div', 'api-send-stats flex items-baseline justify-between gap-2', phases, total)

  stats.setAttribute('aria-hidden', 'true')

  const node = el(
    'div',
    'api-send-meter grow min-w-0 flex flex-col justify-center gap-1.5',
    rail,
    stats,
  )

  let phase = 'idle'
  let clock = 0
  let outMs = null
  let inMs = null
  let serverMs = null
  let sizeBytes = null
  let byteDriven = false
  let floorDone = false
  let bodyDone = false
  let raf = 0
  const timers = new Set()

  const after = (ms, fn) => {
    const id = setTimeout(() => {
      timers.delete(id)
      fn()
    }, ms)
    timers.add(id)
    return id
  }
  const clearTimers = () => {
    for (const id of timers) clearTimeout(id)
    timers.clear()
  }

  const now = () => performance.now() - clock

  function paint(pct, ms) {
    const duration = reduceMotion() ? 0 : ms
    const returning = phase === 'in' || phase === 'done'
    for (const beam of [beamOut, beamIn]) beam.style.transitionDuration = `${duration}ms`
    spark.style.transitionDuration = `${duration}ms`
    beamOut.style.clipPath = returning
      ? 'inset(0 0 0 0)'
      : `inset(0 ${100 - Math.min(pct, 100)}% 0 0)`
    beamIn.style.clipPath = returning ? `inset(0 0 0 ${pct}%)` : 'inset(0 0 0 100%)'
    spark.style.left = `${pct}%`
  }

  function renderStats() {
    const outValue = outMs ?? (phase === 'out' || phase === 'wait' ? now() : null)
    const inValue = inMs ?? (phase === 'in' ? now() - (outMs ?? 0) : null)

    const parts = []
    const split = serverMs != null && outValue != null && serverMs > 0 && serverMs <= outValue
    if (split) {
      parts.push(stat(t('tryit.meterNet'), num(outValue - serverMs), t('tryit.meterNetTitle')))
      parts.push(stat(t('tryit.meterServer'), num(serverMs), t('tryit.meterServerTitle')))
    } else if (outValue != null) {
      parts.push(stat(t('tryit.meterOut'), num(outValue), t('tryit.meterOutTitle')))
    }
    if (inValue != null) parts.push(stat(t('tryit.meterIn'), num(inValue), t('tryit.meterInTitle')))
    if (!split && sizeBytes != null) {
      parts.push(stat(t('tryit.meterSize'), formatBytes(sizeBytes), t('tryit.meterSizeTitle')))
    }

    phases.replaceChildren(...interleave(parts))
    const totalValue = outMs != null && inMs != null ? outMs + inMs : now()
    total.replaceChildren(text(t('tryit.duration', { ms: Math.round(totalValue) })))
    total.title = t('tryit.meterTotalTitle')
  }

  function tick() {
    renderStats()
    raf = requestAnimationFrame(tick)
  }

  function stopTicking() {
    if (raf) cancelAnimationFrame(raf)
    raf = 0
  }

  function sealOut() {
    if (phase !== 'out' && phase !== 'wait') return
    const elapsed = now()
    const duration = Math.max(SEAL_MS, SWEEP_MS + SEAL_MS - elapsed)
    rail.classList.remove('is-waiting')
    paint(100, duration)
    after(duration, startReturn)
  }

  function startReturn() {
    phase = 'in'
    rail.classList.add('is-returning')
    // The body may already be fully read: nothing else would then end the sequence.
    if (byteDriven) {
      finish()
      return
    }
    paint(0, RETURN_MS)
    after(RETURN_MS, () => {
      floorDone = true
      finish()
    })
  }

  function finish() {
    if (phase !== 'in' || !floorDone || !bodyDone) return
    phase = 'done'
    const settleMs = byteDriven ? 120 : 0
    paint(0, settleMs)
    rail.classList.add('is-done')
    stopTicking()
    renderStats()
    after(settleMs, () => onSettled?.())
  }

  return {
    node,

    start(originMs) {
      clearTimers()
      stopTicking()
      phase = 'out'
      clock = originMs ?? performance.now()
      outMs = inMs = serverMs = sizeBytes = null
      byteDriven = floorDone = bodyDone = false

      rail.className = 'api-send-rail'
      node.classList.add('is-live')
      paint(0, 0)
      rail.offsetWidth // forces the reflow so the 0% is committed
      paint(OUT_HOLD, SWEEP_MS)
      after(SWEEP_MS, () => {
        if (phase !== 'out') return
        phase = 'wait'
        rail.classList.add('is-waiting')
      })
      announce(t('tryit.sending'))
      tick()
    },

    headers({ serverMs: server, atMs } = {}) {
      if (phase !== 'out' && phase !== 'wait') return
      outMs = (atMs ?? performance.now()) - clock
      if (server != null) serverMs = server
      sealOut()
    },

    progress(received, contentLength) {
      if (phase !== 'in' && phase !== 'out' && phase !== 'wait') return
      if (!byteDriven && contentLength >= BYTE_DRIVEN_MIN) byteDriven = true
      if (!byteDriven || phase !== 'in' || !contentLength) return
      // A compressed body decodes to more bytes than its Content-Length.
      const ratio = Math.min(1, received / contentLength)
      paint(100 - ratio * 100, 120)
    },

    done({ sizeBytes: size = null, serverMs: server = null, atMs } = {}) {
      if (phase === 'done' || phase === 'error' || phase === 'idle') return
      if (inMs == null) inMs = Math.max(0, (atMs ?? performance.now()) - clock - (outMs ?? 0))
      if (size != null) sizeBytes = size
      if (server != null && serverMs == null) serverMs = server
      bodyDone = true
      if (byteDriven) floorDone = true
      finish()
    },

    fail() {
      if (phase === 'idle' || phase === 'done') return
      if (outMs == null) outMs = now()
      phase = 'error'
      clearTimers()
      stopTicking()
      rail.className = 'api-send-rail is-error'
      renderStats()
    },
  }
}

function stat(label, value, title) {
  const node = el(
    'span',
    'api-send-stat whitespace-nowrap',
    el('span', 'text-subtle', text(label)),
    text(` ${value}`),
  )
  node.title = title
  return node
}

function interleave(parts) {
  return parts.flatMap((part, i) => (i ? [el('span', 'text-faint', text('·')), part] : [part]))
}

const num = (value) => (value < 0.5 ? t('tryit.durationSub') : String(Math.round(value)))
