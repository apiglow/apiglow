// The application's top bar. Every value arrives already resolved — `app.js`
// reads the host config and hands over the parts (rule 10).
//
// Four zones, and the order is the reading (§5.16): which document, how to
// find something in it, what to act on it with, and — last, set apart — the
// app itself. The parts are named rather than ordered because the bar composes
// a brand block, a search trigger that changes shape with the viewport and
// several groups of tools, and a positional signature could only tell them
// apart by counting.
import { el, iconButton, text } from '../components/dom.js'
import { SEARCH_SVG } from '../components/icons.js'
import { searchTrigger } from '../components/search-palette.js'
import { t } from '../i18n/index.js'
import { homeHash } from '../router.js'

// A button dressed as a field, centered from md up: the real input lives in
// the palette. Below md there is no room for a field and the icon below takes
// over — one visible trigger at a time is what keeps the palette's accessible
// name unambiguous.
//
// `compact` is the multi-spec bar's: each width is reached one breakpoint
// later, because at lg the acting zone leaves the naming side about 150 px, and
// the active API's name does not fit in what the selector leaves of them.
export function headerSearchField(onOpen, { compact = false } = {}) {
  const field = searchTrigger(
    onOpen,
    // Narrow where the bar is tight and wide where it is not: at md the field
    // and the two flanks together are within a few pixels of the viewport, and
    // a field is still a field at 176 px.
    `input input-sm w-44 ${compact ? 'xl:w-72 2xl:w-96' : 'lg:w-72 xl:w-96'} cursor-pointer items-center gap-2 bg-base-200/40 text-subtle transition-colors hover:bg-base-200`,
  )
  // The shortcut chip is worth 55 px of a 176 px field only where the field has
  // them to spare. While it is that narrow the placeholder would ellipse to pay
  // for it, which trades the thing that says what the control does for the
  // thing that says how to reach it faster.
  field.querySelector('kbd')?.classList.add(compact ? 'max-xl:hidden' : 'max-lg:hidden')
  return field
}

// The phone's search: the same palette, one tap, in the bar rather than two
// taps deep inside the navigation drawer. On a documentation site this is the
// first thing a reader reaches for, and it was the one control the small
// screens did not carry.
export function headerSearchButton(onOpen) {
  const button = iconButton(
    'btn btn-sm btn-ghost btn-square md:hidden',
    SEARCH_SVG,
    t('search.placeholder'),
  )
  button.addEventListener('click', onOpen)
  return button
}

// The 1 px rule that separates two zones. Present only where both sides are —
// the search zone folds away below md and takes its own rules with it.
function zoneRule() {
  return el('div', 'h-6 w-px shrink-0 bg-base-300')
}

// The active spec's title, next to the selector that changes it: where the
// reader is, hence the text weight of a crumb rather than the brand's display
// face. Zero basis grown back up to the content, like the brand, and a grow
// factor that serves it first: the brand gets what a full title leaves over.
//
// Below sm it is alone (the brand steps aside, see `header`) and may have
// barely 40 px: two short lines inside the bar's one row say twice as much of
// a title as one line would.
function specHomeLink(title) {
  const link = el(
    'a',
    'flex h-8 min-w-8 max-w-fit grow-[999] basis-0 items-center rounded-box px-2 text-sm font-medium hover:bg-base-200 transition-colors max-sm:-ml-1 max-sm:px-0 max-sm:text-xs max-sm:leading-tight',
    el('span', 'min-w-0 sm:truncate max-sm:line-clamp-2 max-sm:wrap-anywhere', text(title)),
  )
  link.href = homeHash()
  const label = t('spec.home', { title })
  link.setAttribute('aria-label', label)
  link.title = label
  return link
}

// The links leading to the active spec's home, told whether they are on it.
// None in single-spec.
export function markSpecHome(bar, isHome) {
  for (const link of bar.querySelectorAll('[data-spec-home]')) {
    if (isHome) link.setAttribute('aria-current', 'page')
    else link.removeAttribute('aria-current')
  }
}

export function header({
  branding,
  apiVersion = null,
  navToggle = null,
  specSwitcher = null,
  specTitle = null,
  status = [],
  searchField = null,
  searchButton = null,
  tools = [],
  appMenu = null,
}) {
  // The branding block leads back to the home (of the active spec in multi-spec).
  // Below sm the start zone wraps (see the return below), and a flex line
  // breaks on each item's basis, not on what it could shrink to: at its own
  // width the brand would go to a second line rather than truncate. A zero
  // basis grown back up to its content keeps it on the first line, ellipsing —
  // down to 4 rem, below which a name is a letter and an ellipsis, and a
  // second line (allowed under 360 px) reads better.
  //
  // Next to a spec title the brand is what yields, at every width. Below sm it
  // is not there at all: it and the title are one link, and the title is the
  // one that says where the reader is. Above, the grid is what gives it a floor
  // (logo and version, the name gone) that a flex row cannot state: the
  // min-content width of a nowrap name is the whole name.
  const multiSpec = specTitle !== null
  const titleApart = multiSpec && specTitle.trim() !== String(branding.productName).trim()
  const brand = el(
    'a',
    titleApart
      ? `grid grid-flow-col ${branding.logoUrl ? 'grid-cols-[2rem_minmax(0,max-content)]' : 'grid-cols-[minmax(3rem,max-content)]'} max-w-fit grow basis-0 items-center gap-2 px-2 rounded-box hover:bg-base-200 transition-colors max-sm:hidden`
      : 'flex min-w-0 items-center gap-2 px-2 rounded-box hover:bg-base-200 transition-colors max-sm:grow max-sm:basis-0 max-sm:min-w-16 max-sm:max-w-fit',
  )
  brand.href = homeHash()
  let specHome = null
  if (multiSpec) {
    specHome = specHomeLink(specTitle)
    specHome.dataset.specHome = ''
    brand.dataset.specHome = ''
    // One name for both: the brand says it wherever the brand is, and the title
    // takes over below sm.
    if (!titleApart) {
      // An `aria-label` replaces the content, so it restates the version the
      // brand paints next to the name.
      const label = t('spec.home', {
        title: apiVersion ? `${specTitle} ${apiVersion}` : specTitle,
      })
      brand.setAttribute('aria-label', label)
      brand.title = label
      brand.classList.add('max-sm:hidden')
      specHome.classList.add('sm:hidden')
    }
  }
  if (branding.logoUrl) {
    const logo = el('img', 'h-8 w-8 shrink-0 object-contain')
    logo.src = branding.logoUrl
    logo.alt = ''
    brand.append(logo)
  }
  // `min-w-0` as well as `truncate`: a flex item refuses to go below its
  // content's width without it, and the name would then push the zone wider
  // instead of ellipsing — which is how the whole brand block gets squeezed
  // out of a narrow bar rather than shortened.
  const name = el(
    'span',
    'font-display min-w-0 truncate text-lg font-semibold tracking-tight',
    text(branding.productName),
  )
  // Below sm the logo is the identity on its own and the name yields the ~80 px
  // the acting zone cannot give up — a glyph has one size, a word does not. An
  // install with no logo has nothing else to be recognised by, so there the
  // name stays at every width.
  if (branding.logoUrl) name.classList.add('max-sm:hidden')
  brand.append(name)
  // The version is the first thing to go, and it goes early: it is on the home
  // page, in the diagnostics and in the document title, whereas the API's own
  // name has nowhere else to be. Below lg its 60 px are what let that name read
  // in full instead of ending in an ellipsis. In multi-spec the bar is that
  // tight up to xl.
  if (apiVersion)
    brand.append(
      el(
        'span',
        `badge badge-ghost badge-sm font-mono ${multiSpec ? 'max-xl:hidden' : 'max-lg:hidden'}`,
        text(String(apiVersion)),
      ),
    )
  // The status badges sit with the brand, not with the tools: they qualify the
  // document the bar names — "Petstore 1.0.27, changed, patched" reads as one
  // block — and the acting zone stays nothing but actions.
  //
  // `grow basis-0` on both flanks rather than daisyUI's flat halves: they still
  // split the leftover space evenly — which is what keeps the search centered —
  // but they yield instead of spilling sideways over each other, which is what
  // used to force a line per zone on every phone.
  //
  // The two flanks yield differently, and that asymmetry is the whole layout:
  // the naming side may be squeezed (the version drops, then the name, then
  // the rest truncates), the acting side may not — a glyph has one size. Hence
  // `min-w-fit` on the end and `min-w-0` on the start. One line then holds from
  // 320 px up, and `max-sm:flex-wrap` is the net under the widest phone case
  // (both status badges up at once), where wrapping beats a clipped bar.
  return el(
    'header',
    'navbar bg-base-100 border-b border-base-300 min-h-14 gap-1 px-2 flex-wrap gap-y-1',
    el(
      'div',
      'navbar-start min-w-0 grow basis-0 gap-1 max-sm:flex-wrap',
      navToggle,
      brand,
      specSwitcher,
      specHome,
      ...status,
    ),
    searchField
      ? el(
          'div',
          'navbar-center hidden shrink-0 gap-3 md:flex',
          zoneRule(),
          searchField,
          zoneRule(),
        )
      : null,
    el(
      'div',
      // Half the gap on a phone: six ghost glyphs with no border to separate
      // anyway, and the 12 px are what keep the API name readable at 360 px.
      'navbar-end min-w-fit grow basis-0 gap-0.5 sm:gap-1 lg:gap-2 max-sm:flex-wrap',
      searchButton,
      ...tools,
      appMenu ? zoneRule() : null,
      appMenu,
    ),
  )
}
