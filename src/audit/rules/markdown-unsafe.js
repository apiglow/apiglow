import { placeOf } from '../locate.js'
import { FORBIDDEN_TAGS } from '../../openapi/sanitize-policy.js'
import { markdownFields, markdownLinks, openTags } from '../markdown-text.js'

// The lists and patterns below mirror DOMPurify's html profile (purify.es.mjs) at this version:
// compare them again before changing it.
export const DOMPURIFY_VERSION = '3.5.0'

const ALLOWED_TAGS = new Set(
  `a abbr acronym address area article aside audio b bdi bdo big blink blockquote body br
  canvas caption center cite code col colgroup content data datalist dd decorator del details
  dfn dialog dir div dl dt element em fieldset figcaption figure font footer h1 h2 h3 h4 h5 h6
  head header hgroup hr html i img ins kbd label legend li main map mark marquee menu menuitem
  meter nav nobr ol optgroup option output p picture pre progress q rp rt ruby s samp search
  section shadow slot small source spacer span strike strong sub summary sup table tbody td
  template tfoot th thead time tr track tt u ul var video wbr`.split(/\s+/),
)
const ALLOWED_ATTRIBUTES = new Set(
  `accept action align alt autocapitalize autocomplete autopictureinpicture autoplay background
  bgcolor border capture cellpadding cellspacing checked cite class clear color cols colspan
  command commandfor controls controlslist coords crossorigin datetime decoding default dir
  disabled disablepictureinpicture disableremoteplayback download draggable enctype
  enterkeyhint exportparts face for headers height hidden high href hreflang id inert inputmode
  integrity ismap kind label lang list loading loop low max maxlength media method min minlength
  multiple muted name nonce noshade novalidate nowrap open optimum part pattern placeholder
  playsinline popover popovertarget popovertargetaction poster preload pubdate radiogroup
  readonly rel required rev reversed role rows rowspan spellcheck scope selected shape size
  sizes slot span srclang start src srcset step style summary tabindex title translate type
  usemap valign value width wrap xmlns`.split(/\s+/),
)
const URI_SAFE_ATTRIBUTES = new Set([
  'alt',
  'class',
  'for',
  'id',
  'label',
  'name',
  'pattern',
  'placeholder',
  'role',
  'summary',
  'title',
  'value',
  'style',
  'xmlns',
])
const DATA_URI_TAGS = new Set(['audio', 'video', 'img', 'source', 'image', 'track'])
const DATA_ATTRIBUTE = /^data-[-\w.·-￿]+$/
const ARIA_ATTRIBUTE = /^aria-[-\w]+$/
const ALLOWED_URI =
  /^(?:(?:(?:f|ht)tps?|mailto|tel|callto|sms|cid|xmpp|matrix):|[^a-z]|[a-z+.-]+(?:[^a-z+.\-:]|$))/i
const ATTRIBUTE_WHITESPACE = new RegExp(
  `[${range(0x00, 0x20)}${range(0xa0)}${range(0x1680)}${range(0x180e)}${range(0x2000, 0x2029)}${range(0x205f)}${range(0x3000)}]`,
  'g',
)

export const markdownUnsafe = {
  id: 'markdown-unsafe',
  category: 'readiness',
  severity: 'warning',
  run(ctx, check) {
    for (const { dataPath, renders } of markdownFields(ctx)) {
      let judged = false
      let construct = null
      for (const { inline, code } of renders) {
        const tags = openTags(code)
        const links = markdownLinks(code, inline)
        if (!tags.length && !links.length) continue
        judged = true
        construct = firstStripped(tags, links)
        if (construct !== null) break
      }
      if (!judged) continue
      check(construct === null, {
        ...placeOf(ctx.operations, dataPath),
        dataPath,
        params: construct === null ? {} : { construct },
      })
    }
  },
}

function firstStripped(tags, links) {
  const items = [
    ...tags.map((tag) => ({ index: tag.index, construct: strippedFromTag(tag) })),
    ...links.map((link) => ({
      index: link.index,
      construct: link.image
        ? strippedUrl('img', 'src', link.target)
        : strippedUrl('a', 'href', link.target),
    })),
  ].sort((a, b) => a.index - b.index)
  return items.find((item) => item.construct !== null)?.construct ?? null
}

function strippedFromTag({ name, attributes }) {
  const tag = name.toLowerCase()
  if (!ALLOWED_TAGS.has(tag) || FORBIDDEN_TAGS.includes(tag)) return `<${name}>`
  for (const { name: attribute, value } of attributes) {
    const lower = attribute.toLowerCase()
    if (DATA_ATTRIBUTE.test(lower) || ARIA_ATTRIBUTE.test(lower)) continue
    if (!ALLOWED_ATTRIBUTES.has(lower)) return attribute
    if (lower === 'for' && tag !== 'label' && tag !== 'output') return attribute
    const url = strippedUrl(tag, lower, value ?? '')
    if (url !== null) return url
  }
  return null
}

function strippedUrl(tag, attribute, value) {
  if (URI_SAFE_ATTRIBUTES.has(attribute) || !value) return null
  if (ALLOWED_URI.test(value.replace(ATTRIBUTE_WHITESPACE, ''))) return null
  if (
    (attribute === 'src' || attribute === 'href') &&
    value.startsWith('data:') &&
    DATA_URI_TAGS.has(tag)
  )
    return null
  const scheme = /^[^:]*:/.exec(value.trim())
  return scheme ? scheme[0] : value
}

function range(from, to = from) {
  const unit = (code) => `\\u${code.toString(16).padStart(4, '0')}`
  return from === to ? unit(from) : `${unit(from)}-${unit(to)}`
}
