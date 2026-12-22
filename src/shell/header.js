import { el, iconButton, text } from '../components/dom.js'
import { SEARCH_SVG } from '../components/icons.js'
import { searchTrigger } from '../components/search-palette.js'
import { t } from '../i18n/index.js'
import { homeHash } from '../router.js'

export function headerSearchField(onOpen, { compact = false } = {}) {
  const field = searchTrigger(
    onOpen,
    `input input-sm w-44 ${compact ? 'xl:w-72 2xl:w-96' : 'lg:w-72 xl:w-96'} cursor-pointer items-center gap-2 bg-base-200/40 text-subtle transition-colors hover:bg-base-200`,
  )
  field.querySelector('kbd')?.classList.add(compact ? 'max-xl:hidden' : 'max-lg:hidden')
  return field
}

export function headerSearchButton(onOpen) {
  const button = iconButton(
    'btn btn-sm btn-ghost btn-square md:hidden',
    SEARCH_SVG,
    t('search.placeholder'),
  )
  button.addEventListener('click', onOpen)
  return button
}

function zoneRule() {
  return el('div', 'h-6 w-px shrink-0 bg-base-300')
}

// `grow-[999]`: the title reaches its full width before the brand gets any.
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
  // Zero basis: a flex line breaks on the basis, so at its own width the brand
  // would wrap instead of truncating. The grid gives it a floor (logo and version)
  // that flex cannot: a nowrap name's min-content width is the whole name.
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
    if (!titleApart) {
      // `aria-label` replaces the content, so it must restate the visible version.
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
  const name = el(
    'span',
    'font-display min-w-0 truncate text-lg font-semibold tracking-tight',
    text(branding.productName),
  )
  if (branding.logoUrl) name.classList.add('max-sm:hidden')
  brand.append(name)
  if (apiVersion)
    brand.append(
      el(
        'span',
        `badge badge-ghost badge-sm font-mono ${multiSpec ? 'max-xl:hidden' : 'max-lg:hidden'}`,
        text(String(apiVersion)),
      ),
    )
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
      'navbar-end min-w-fit grow basis-0 gap-0.5 sm:gap-1 lg:gap-2 max-sm:flex-wrap',
      searchButton,
      ...tools,
      appMenu ? zoneRule() : null,
      appMenu,
    ),
  )
}
