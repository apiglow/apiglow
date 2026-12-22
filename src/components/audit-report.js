import { CATEGORIES, GRADES, gradeFor, LOWEST_GRADE } from '../audit/constants.js'
import { profileDetail, toAuditMarkdown } from '../export/audit-markdown.js'
import { currentLanguage, t } from '../i18n/index.js'
import { opHash } from '../router.js'
import { copyTextButton } from './copy-button.js'
import { el, icon, text } from './dom.js'
import { downloadAction, downloadsBar } from './download-action.js'
import {
  CALLOUT_TIP_SVG,
  CHECK_MARK_SVG_SM,
  CHEVRON_RIGHT_SVG,
  CHEVRON_SVG_SM,
  COPY_SVG_SM,
  JUMP_SVG,
} from './icons.js'

const SEVERITY_BADGE = {
  error: 'badge badge-sm badge-soft badge-error',
  warning: 'badge badge-sm badge-soft badge-warning',
  info: 'badge badge-sm badge-soft badge-info',
}

const ROW_BADGE = 'shrink-0 self-start sm:w-28 justify-center sm:mt-0.5'

const GRADE_TEXT = {
  A: 'text-success',
  B: 'text-success',
  C: 'text-warning',
  D: 'text-warning',
  F: 'text-error',
}
const GRADE_PROGRESS = {
  A: 'progress progress-success',
  B: 'progress progress-success',
  C: 'progress progress-warning',
  D: 'progress progress-warning',
  F: 'progress progress-error',
}

const SEVERITIES = ['error', 'warning', 'info']

function figure(n) {
  return new Intl.NumberFormat(currentLanguage()).format(n)
}

class AuditReport extends HTMLElement {
  #report = null
  #download = null
  #progress = null
  #source = null

  set report(report) {
    this.#report = report
    this.#progress = null
    if (this.isConnected) this.#render()
  }

  set download(descriptor) {
    this.#download = descriptor
    this.#source = null
    if (this.isConnected && this.#report) this.#render()
  }

  set progress(share) {
    this.#progress = share
    if (!this.isConnected || this.#report) return
    const bar = this.querySelector('[data-audit-progress]')
    if (bar) bar.value = Math.round(share * 100)
    else this.#render()
  }

  connectedCallback() {
    this.classList.add('block', 'max-w-4xl', 'flex', 'flex-col', 'gap-6')
    if (this.#report || this.#progress !== null) this.#render()
  }

  #render() {
    const report = this.#report
    if (!report) {
      this.replaceChildren(pageHeader(null), loadingCard(this.#progress ?? 0))
      return
    }
    const quote = (finding) => sourceExcerpt(finding, () => this.#text())
    const sections = new Map(
      report.counts.total
        ? report.categories
            .filter((c) => c.findings.length)
            .map((c) => [c.id, categorySection(c, quote)])
        : [],
    )
    this.replaceChildren(
      pageHeader(report),
      overviewCard(report, sections, this.#download),
      helpBlock(),
      ...(sections.size ? sections.values() : [emptyState()]),
    )
  }

  #text() {
    if (!this.#download?.load) return Promise.resolve(null)
    this.#source ??= this.#download.load().catch(() => null)
    return this.#source
  }
}

function pageHeader(report) {
  return el(
    'header',
    'flex flex-col gap-1',
    el(
      'div',
      'flex flex-wrap items-center justify-between gap-2',
      el('h1', 'text-2xl font-bold', text(t('audit.title'))),
      report ? copyButton(() => toAuditMarkdown(report)) : null,
    ),
    el('p', 'text-sm text-subtle', text(t('audit.intro'))),
  )
}

function loadingCard(share) {
  const bar = el('progress', 'progress progress-primary w-full')
  bar.max = 100
  bar.value = Math.round(share * 100)
  bar.dataset.auditProgress = ''
  bar.setAttribute('aria-label', t('audit.running'))
  const status = el(
    'p',
    'flex items-center gap-2 font-semibold',
    el('span', 'loading loading-spinner loading-sm text-primary'),
    text(t('audit.running')),
  )
  status.setAttribute('role', 'status')
  return el(
    'section',
    'rounded-box border border-base-300 p-6 flex flex-col gap-3',
    status,
    bar,
    el('p', 'text-xs text-subtle', text(t('audit.runningHint'))),
  )
}

function helpBlock() {
  const details = el(
    'details',
    'group collapse collapse-arrow border border-base-300 bg-base-200/40',
    el('summary', 'collapse-title min-h-0 py-3 text-sm font-bold', text(t('audit.help.title'))),
    el(
      'div',
      'collapse-content flex flex-col gap-4 text-sm pb-4',
      el(
        'div',
        'flex flex-col gap-2',
        el('h3', 'font-bold', text(t('audit.help.grades'))),
        gradeScale(),
        el('p', 'text-subtle', text(t('audit.help.scoring'))),
      ),
      definitionList(
        t('audit.help.severities'),
        SEVERITIES.map((severity) => ({
          term: el('span', SEVERITY_BADGE[severity], text(t(`audit.severity.${severity}`))),
          text: t(`audit.help.severity.${severity}`),
        })),
      ),
      definitionList(
        t('audit.help.categories'),
        CATEGORIES.map((id) => ({
          term: el('span', 'font-bold', text(t(`audit.category.${id}`))),
          text: t(`audit.help.category.${id}`),
        })),
      ),
    ),
  )
  details.dataset.auditHelp = ''
  return details
}

function gradeScale() {
  const bands = GRADES.map(([grade, threshold]) =>
    el(
      'span',
      'flex items-baseline gap-1',
      el('span', `font-bold ${GRADE_TEXT[grade]}`, text(grade)),
      el('span', 'font-mono text-xs text-subtle', text(`≥ ${threshold}`)),
    ),
  )
  bands.push(
    el(
      'span',
      'flex items-baseline gap-1',
      el('span', `font-bold ${GRADE_TEXT[LOWEST_GRADE]}`, text(LOWEST_GRADE)),
      el('span', 'font-mono text-xs text-subtle', text(`< ${GRADES[GRADES.length - 1][1]}`)),
    ),
  )
  return el('div', 'flex flex-wrap gap-x-4 gap-y-1', ...bands)
}

function definitionList(title, entries) {
  return el(
    'div',
    'flex flex-col gap-2',
    el('h3', 'font-bold', text(title)),
    el(
      'dl',
      'flex flex-col gap-1',
      ...entries.flatMap(({ term, text: body }) => [
        el('dt', 'inline', term),
        el('dd', 'text-subtle mb-1', text(body)),
      ]),
    ),
  )
}

function overviewCard(report, sections, download) {
  return el(
    'section',
    'rounded-box border border-base-300 overflow-hidden',
    identityBlock(report, download),
    summaryBlock(report, sections),
  )
}

function identityBlock(report, download) {
  const { api, scope } = report
  const meta = [
    api.version ? t('audit.api.version', { version: api.version }) : null,
    report.openapi ? `OpenAPI ${report.openapi}` : null,
  ].filter(Boolean)
  const head = el(
    'div',
    'flex flex-wrap items-start justify-between gap-x-4 gap-y-2',
    el(
      'div',
      'flex flex-col gap-0.5 min-w-0',
      api.title ? el('h2', 'text-xl font-bold break-words', text(api.title)) : null,
      meta.length ? el('p', 'text-sm text-subtle font-mono', text(meta.join(' · '))) : null,
    ),
  )
  if (download) {
    const bar = downloadsBar([
      downloadAction({
        help: t('welcome.specHelp'),
        helpText: t('welcome.specText'),
        label: t('welcome.specDownload'),
        filename: download.filename,
        load: download.load,
        notes: download.notes,
        onError: download.onError,
      }),
    ])
    bar.classList.remove('mt-4')
    head.append(bar)
  }
  const block = el(
    'div',
    'flex flex-col gap-3 p-4 sm:p-5 bg-base-200/50 border-b border-base-300',
    head,
    contactLine(api),
    scopeFacts(scope),
  )
  block.dataset.auditIdentity = ''
  return block
}

function scopeFacts(scope) {
  return el(
    'dl',
    'flex flex-wrap gap-x-6 gap-y-2',
    ...[
      ['operations', scope.operations],
      ['groups', scope.groups],
      ['webhooks', scope.webhooks],
      ['securitySchemes', scope.securitySchemes],
      ['schemas', scope.schemas],
    ].map(([key, value]) => {
      const fact = el(
        'div',
        'flex flex-col',
        el('dt', 'text-xs text-subtle', text(t(`welcome.${key}`))),
        el('dd', 'text-lg font-semibold tabular-nums leading-tight', text(figure(value))),
      )
      fact.dataset.auditFact = key
      return fact
    }),
  )
}

function contactLine({ contact, license }) {
  const line = el('div', 'flex flex-wrap items-center gap-x-4 gap-y-1 text-sm')
  const contactLabel = contact?.name || contact?.email || contact?.url
  if (contactLabel) {
    const href = contact.url || (contact.email ? `mailto:${contact.email}` : null)
    line.append(labelled(t('audit.api.contact'), String(contactLabel), href))
  }
  if (license?.name || license?.identifier) {
    line.append(
      labelled(t('audit.api.license'), String(license.name || license.identifier), license.url),
    )
  }
  return line.childNodes.length ? line : null
}

function labelled(label, value, href) {
  const safe = safeHref(href)
  const body = safe ? el('a', 'link link-primary', text(value)) : el('span', '', text(value))
  if (safe) {
    body.href = safe
    body.target = '_blank'
    body.rel = 'noopener noreferrer'
  }
  return el('span', 'flex items-center gap-1', el('span', 'text-subtle', text(label)), body)
}

const LINK_SCHEMES = new Set(['http:', 'https:', 'mailto:'])

function safeHref(value) {
  if (typeof value !== 'string' || !value) return null
  try {
    return LINK_SCHEMES.has(new URL(value, window.location.href).protocol) ? value : null
  } catch {
    return null
  }
}

function copyButton(generate) {
  const btn = copyTextButton({
    classes: 'btn btn-sm btn-outline gap-1.5',
    label: () => [icon(COPY_SVG_SM, 'contents'), text(t('audit.copy'))],
    getText: generate,
    announceText: t('audit.copied'),
  })
  btn.dataset.auditCopy = ''
  return btn
}

function severityCounts(counts) {
  return SEVERITIES.filter((severity) => counts[severity]).map((severity) =>
    el(
      'span',
      SEVERITY_BADGE[severity],
      text(t(`audit.count.${severity}`, { n: figure(counts[severity]) })),
    ),
  )
}

function summaryBlock(report, sections) {
  const counts = severityCounts(report.counts)
  const block = el(
    'div',
    'p-4 sm:p-5 grid gap-6 md:grid-cols-[auto_1fr] md:items-center',
    el(
      'div',
      'flex flex-col items-center gap-3 md:min-w-40',
      gradeDial(report),
      el(
        'div',
        'flex flex-wrap justify-center gap-1.5',
        ...(counts.length
          ? counts
          : [el('span', 'badge badge-sm badge-soft badge-success', text(t('audit.noFinding')))]),
      ),
    ),
    el(
      'div',
      'flex flex-col gap-3 min-w-0',
      profileNote(report.profile),
      el(
        'div',
        'grid grid-cols-[auto_1fr_auto] gap-y-0.5',
        ...report.categories.map((category) => categoryBar(category, sections.get(category.id))),
      ),
    ),
  )
  block.dataset.auditSummary = ''
  return block
}

function gradeDial(report) {
  const { grade, score } = report
  const dial = el(
    'div',
    `radial-progress ${grade ? GRADE_TEXT[grade] : 'text-base-300'}`,
    el(
      'span',
      'flex flex-col items-center leading-none',
      el('span', `text-5xl font-bold ${grade ? '' : 'text-subtle'}`, text(grade ?? '—')),
      el(
        'span',
        'text-xs text-subtle mt-1',
        text(grade ? t('audit.score', { score }) : t('audit.ungraded')),
      ),
    ),
  )
  dial.style.setProperty('--value', String(score ?? 0))
  dial.style.setProperty('--size', '7.5rem')
  dial.style.setProperty('--thickness', '0.5rem')
  dial.setAttribute('role', 'img')
  dial.setAttribute(
    'aria-label',
    grade ? `${grade} — ${t('audit.score', { score })}` : t('audit.ungraded'),
  )
  return dial
}

function profileNote(profile) {
  if (!profile?.custom) return null
  const note = el(
    'p',
    'text-xs flex flex-wrap items-center gap-2',
    el('span', 'badge badge-sm badge-outline', text(t('audit.profile.custom'))),
    el('span', 'text-subtle', text(profileDetail(profile))),
  )
  note.dataset.auditProfile = ''
  return note
}

function categoryBar(category, section) {
  const label = t(`audit.category.${category.id}`)
  const bar = el('progress', `${GRADE_PROGRESS[gradeFor(category.score)]} w-full min-w-16`)
  bar.value = category.score
  bar.max = 100
  bar.setAttribute('aria-label', t('audit.scoreOf', { category: label, score: category.score }))
  const score = el('span', 'font-mono text-xs text-subtle text-end', text(`${category.score} %`))
  const row = 'col-span-3 grid grid-cols-subgrid items-center gap-x-3 rounded-field px-2 py-1.5'
  if (!section) {
    return el(
      'div',
      row,
      el(
        'span',
        'flex items-center gap-1.5 text-sm',
        text(label),
        icon(CHECK_MARK_SVG_SM, 'contents text-success'),
      ),
      bar,
      score,
    )
  }
  return jumpToSection(row, label, category.id, section, bar, score)
}

function jumpToSection(row, label, categoryId, section, bar, score) {
  const name = el(
    'span',
    'link link-primary flex items-center gap-1 text-sm w-fit',
    text(label),
    icon(JUMP_SVG, 'contents'),
  )
  const btn = el('button', `${row} text-left cursor-pointer hover:bg-base-200`, name, bar, score)
  btn.type = 'button'
  btn.dataset.auditJump = categoryId
  btn.setAttribute('aria-label', t('audit.jump', { category: label }))
  btn.title = t('audit.jump', { category: label })
  btn.addEventListener('click', () => {
    section.scrollIntoView({ behavior: 'smooth', block: 'start' })
    section.querySelector('h2')?.focus({ preventScroll: true })
  })
  return btn
}

function categorySection(category, quote) {
  const heading = el(
    'h2',
    'text-lg font-bold flex flex-wrap items-center gap-2 scroll-mt-4',
    text(t(`audit.category.${category.id}`)),
    el('span', 'badge badge-sm badge-ghost font-mono', text(`${category.score} %`)),
    ...severityCounts(category.counts),
  )
  heading.tabIndex = -1
  const section = el(
    'section',
    'flex flex-col gap-3 scroll-mt-4',
    heading,
    el(
      'ul',
      'rounded-box border border-base-300 divide-y divide-base-300 overflow-hidden',
      ...groupByRule(category.findings).map((group) => ruleGroup(group, quote)),
    ),
  )
  section.dataset.auditCategory = category.id
  return section
}

// Relies on the engine's sort: the findings of one rule are consecutive.
function groupByRule(findings) {
  const groups = []
  for (const finding of findings) {
    const last = groups[groups.length - 1]
    if (last?.ruleId === finding.ruleId) last.findings.push(finding)
    else groups.push({ ruleId: finding.ruleId, severity: finding.severity, findings: [finding] })
  }
  return groups
}

const OCCURRENCE_PAGE = 50

function ruleGroup(group, quote) {
  const row = el('li', 'flex flex-col sm:flex-row sm:items-start gap-2 sm:gap-3 px-4 py-3')
  row.dataset.ruleId = group.ruleId
  row.append(
    el(
      'span',
      `${SEVERITY_BADGE[group.severity]} ${ROW_BADGE}`,
      text(t(`audit.severity.${group.severity}`)),
    ),
    group.findings.length === 1
      ? singleFinding(group.findings[0], quote)
      : foldedGroup(group, quote),
  )
  return row
}

function singleFinding(finding, quote) {
  const row = el(
    'div',
    'flex flex-col gap-1 min-w-0 flex-1',
    el('p', 'text-sm font-medium', text(t(`audit.rule.${finding.ruleId}.message`, finding.params))),
    locationLine(finding),
    quote(finding),
    rationale(finding),
  )
  row.dataset.auditFinding = finding.ruleId
  return row
}

function foldedGroup(group, quote) {
  const count = group.findings.length
  const label = t(`audit.rule.${group.ruleId}.label`)
  const chevron = icon(CHEVRON_RIGHT_SVG, 'contents')
  const summary = el(
    'summary',
    'text-sm font-medium cursor-pointer flex items-center gap-2 list-none',
    el('span', 'link link-hover min-w-0', text(label)),
    el('span', 'badge badge-sm badge-ghost font-mono', text(figure(count))),
    chevron,
  )
  summary.setAttribute('aria-label', `${label} — ${t('audit.group.occurrences', { n: count })}`)
  const list = el('div', 'flex flex-col gap-2')
  const details = el(
    'details',
    'group min-w-0 flex-1',
    summary,
    el('div', 'mt-3 flex flex-col gap-3', rationaleText(group.findings[0]), list),
  )
  let rendered = 0
  const more = el('button', 'btn btn-xs btn-ghost self-start')
  more.type = 'button'
  more.dataset.auditMore = group.ruleId
  const showNext = () => {
    const next = group.findings.slice(rendered, rendered + OCCURRENCE_PAGE)
    list.append(...next.map((finding) => occurrenceRow(finding, quote)))
    rendered += next.length
    const remaining = count - rendered
    more.replaceChildren(text(t('audit.group.showMore', { n: figure(remaining) })))
    more.classList.toggle('hidden', remaining === 0)
  }
  more.addEventListener('click', showNext)
  list.after(more)
  details.addEventListener('toggle', () => {
    if (details.open && !rendered) showNext()
  })
  return details
}

function occurrenceRow(finding, quote) {
  const row = el(
    'div',
    'flex flex-col gap-0.5 min-w-0 border-s-2 border-base-300 ps-3 py-0.5',
    locationLine(finding),
    el('p', 'text-sm text-subtle', text(t(`audit.rule.${finding.ruleId}.message`, finding.params))),
    quote(finding),
  )
  row.dataset.auditFinding = finding.ruleId
  return row
}

function locationLine(finding) {
  const line = el('div', 'flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs min-w-0')
  if (finding.opRef) {
    const link = el('a', 'link link-primary font-mono py-1 break-all', text(finding.location))
    link.href = opHash(finding.opRef)
    link.dataset.auditLink = finding.opRef
    line.append(link)
  } else {
    if (finding.location) {
      line.append(el('span', 'font-mono font-medium break-all min-w-0', text(finding.location)))
    }
    if (finding.hidden) {
      line.append(el('span', 'badge badge-xs badge-ghost', text(t('audit.hidden'))))
    } else if (finding.dataPath) {
      const pointer = el(
        'code',
        'font-mono text-faint break-all min-w-0',
        text(shortPointer(finding.dataPath)),
      )
      pointer.title = finding.dataPath
      line.append(pointer)
    }
  }
  return line.childNodes.length ? line : null
}

const POINTER_MAX_SEGMENTS = 9
const POINTER_KEPT_TAIL = 4

function shortPointer(path) {
  const segments = path.split('/')
  if (segments.length <= POINTER_MAX_SEGMENTS) return path
  const head = segments.slice(0, POINTER_MAX_SEGMENTS - POINTER_KEPT_TAIL)
  const tail = segments.slice(-POINTER_KEPT_TAIL)
  return `${head.join('/')}/…/${tail.join('/')}`
}

function rationale(finding) {
  return el(
    'details',
    'group/why flex flex-col gap-1',
    el(
      'summary',
      'text-xs cursor-pointer w-fit py-1 list-none flex items-center gap-1 text-subtle hover:text-base-content',
      el('span', 'link link-hover', text(t('audit.why'))),
      icon(
        CHEVRON_SVG_SM,
        'contents [&>svg]:transition-transform group-open/why:[&>svg]:rotate-180',
      ),
    ),
    rationaleText(finding),
  )
}

function rationaleText(finding) {
  const key = `audit.rule.${finding.ruleId}`
  return el(
    'div',
    'flex flex-col gap-2 text-xs rounded-box bg-base-200/60 p-3',
    el('p', 'text-subtle', text(t(`${key}.why`, finding.params))),
    el(
      'p',
      'flex gap-2',
      icon(CALLOUT_TIP_SVG, 'contents [&>svg]:size-4 text-success'),
      el(
        'span',
        '',
        el('span', 'font-semibold', text(`${t('audit.howToFix')} `)),
        text(t(`${key}.fix`, finding.params)),
      ),
    ),
  )
}

function emptyState() {
  const alert = el(
    'div',
    'alert alert-success alert-soft items-start',
    icon(CHECK_MARK_SVG_SM, 'contents [&>svg]:size-5'),
    el(
      'div',
      'flex flex-col gap-1',
      el('span', 'font-bold', text(t('audit.empty.title'))),
      el('span', 'text-sm', text(t('audit.empty.hint'))),
    ),
  )
  alert.setAttribute('role', 'status')
  return alert
}

const EXCERPT_CONTEXT = 1
const EXCERPT_WIDTH = 100

function sourceExcerpt(finding, loadText) {
  const { line, column } = finding.params ?? {}
  if (finding.ruleId !== 'document-syntax' || !Number.isInteger(line)) return null
  const slot = el('div', 'min-w-0')
  loadText().then((source) => {
    const lines = typeof source === 'string' ? source.split(/\r?\n/) : []
    if (line < 1 || line > lines.length) return
    const first = Math.max(1, line - EXCERPT_CONTEXT)
    const last = Math.min(lines.length, line + EXCERPT_CONTEXT)
    const from = Math.max(0, (column ?? 1) - 1 - EXCERPT_WIDTH / 2)
    const cut = (textLine) => {
      const piece = textLine.slice(from, from + EXCERPT_WIDTH)
      return `${from ? '…' : ''}${piece}${textLine.length > from + EXCERPT_WIDTH ? '…' : ''}`
    }
    const code = el('div', 'mockup-code text-xs before:hidden pt-3 pb-3')
    for (let at = first; at <= last; at += 1) {
      const pre = el(
        'pre',
        at === line ? 'bg-error/25' : '',
        el('code', '', text(cut(lines[at - 1]))),
      )
      pre.dataset.prefix = String(at)
      code.append(pre)
      if (at === line && column) {
        const lead = lines[at - 1].slice(from, column - 1).replace(/[^\t]/g, ' ')
        const caret = el('pre', 'text-error', el('code', '', text(`${from ? ' ' : ''}${lead}^`)))
        caret.dataset.prefix = ''
        code.append(caret)
      }
    }
    code.setAttribute('aria-label', t('audit.excerpt', { line }))
    code.setAttribute('role', 'group')
    slot.append(code)
  })
  return slot
}

if (!customElements.get('audit-report')) customElements.define('audit-report', AuditReport)
