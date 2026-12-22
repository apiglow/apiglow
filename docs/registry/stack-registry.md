# Stack registry — the pinned platform, against what is published

Maintained by `/audit`. The auditable extension of
CLAUDE.md's "Stack (pinned)" section: one row per dependency and per
platform dimension. Every `/audit deps` run starts from this file. `Latest known` is only ever written from a source fetched
during a run — `—` means never checked online yet.

Every specifier is exact and `npm audit` reports no advisory. A row whose
`Latest known` is ahead of its pin is an update still to review.

**Active plan**: none

## App scope — runtime deps shipped in the bundle (architecture.md §14.2: open for spec/format work)

Ritual common to every row: exact pin, `src/credits.js` updated, bundle-
size delta on `dist/app.js` measured and reported.

**The credits coupling has two guards, and only one is automatic**:
`tests/credits.test.js` compares `src/credits.js`
against `package.json`, so it goes green by itself once both move — but
`tests/e2e/about.spec.js:30-38` **hard-codes** versions and must be edited
by hand. It covers seven of the ten bundled credits — daisyUI, Tailwind,
ref-parser, js-yaml, Marked, DOMPurify, highlight.js — and **omits
`json-p3`, `yaml` and Source Serif 4**, credited like the rest; closing
that gap is a guard-net question for `/audit tests`, not a pin question. The hand-edit
applies to the daisyUI and Tailwind rows in the build table below as much
as to the app rows, because both are bundled credits.

| Dependency | Pinned | Latest known | Source of truth | Ritual specifics |
|---|---|---|---|---|
| @apidevtools/json-schema-ref-parser | 16.0.0 | 16.1.8 | npm + github.com/APIDevTools/json-schema-ref-parser/releases | `undici` stays external in `vite.config.js` (Node-only path) and absent from `dist/app.js` — the built bundle keeps a single unresolved `await import("undici")` on that path, which is the check. Declares `node >=22.19.0`, so it sets a floor under the `.nvmrc` row. Carries `js-yaml` (bundled into `dist/app.js`) and `undici` as ranged dependencies: an `npm audit` finding on either is fixed in `package-lock.json` within that range |
| dompurify | 3.5.0 | 3.5.2 | npm + github.com/cure53/DOMPurify/releases | sanitizer behavior is a product feature — read release notes for sanitization changes, compare the lists `src/audit/rules/markdown-unsafe.js` mirrors before moving its `DOMPURIFY_VERSION`, re-run the XSS e2e (`tests/e2e/sanitize.spec.js`) |
| highlight.js | 11.12.0 | 11.13.0 | npm + github.com/highlightjs/highlight.js (CHANGES.md) | rendering snapshots may legitimately move — deliberate review. Only the eleven grammars imported one by one in `src/components/markdown.js:2-13` are in scope; upstream themes are not — the hljs palette is hand-written at `src/styles/app.css:689+` |
| json-p3 | 2.2.2 | 3.1.0 | npm + github.com/jg-rp/json-p3 | bundled credit like its four neighbours, but **not** asserted by `tests/e2e/about.spec.js` — only `tests/credits.test.js` guards it |
| marked | 18.0.9 | 18.4.4 | npm + github.com/markedjs/marked/releases | ditto; DOMPurify downstream absorbs output changes but review anyway |
| yaml | 2.9.1 | 2.9.1 | npm + github.com/eemeli/yaml/releases | the tolerant reader (`docs/architecture.md` §14.21), never in `dist/app.js`: it ships in `dist/read-document.js`, whose size is the delta to measure; `dist/cli.js` imports it from the install. Error codes and node source ranges are what the app reads from it (`src/openapi/read-document.js`, `src/audit/positions.js`) — review release notes for both. Bundled credit asserted only by `tests/credits.test.js` |

## Build scope — toolchain, Node, CI

| Dependency / dimension | Pinned | Latest known | Source of truth | Ritual specifics |
|---|---|---|---|---|
| vite | 8.2.6 | 8.4.5 | npm + vite.dev/releases | verify single-file `dist/app.js`, `import.meta.url` asset resolution (rule 4), `undici` external; full e2e on the packed tarball. **Carries most of the repo's transitive dependencies** (`postcss`, and `nanoid` under it — the ref-parser row has the others), so `npm audit` findings surface here — they are usually fixable in `package-lock.json` alone, within the existing range, and a vite bump is the wrong first reflex |
| tailwindcss + @tailwindcss/vite | 4.3.3 | 4.3.5 | npm + github.com/tailwindlabs/tailwindcss/releases | diff the built CSS (purge behavior); full e2e; **also a bundled credit** — `src/credits.js` version moves with it |
| daisyui | 5.7.17 | 5.8.3 | npm + daisyui.com/docs/changelog | **the suites are the acceptance — see "The daisyUI ritual is test-first" below**; re-sync the pinned skill (`skills-lock.json` hash); rule 3 — the theme count is not re-derived by hand, `scripts/check-dist.mjs` holds it as `EXPECTED_THEMES` (**37**) and `npm run check:dist` is the check; **also a bundled credit** — `src/credits.js` version moves with it |
| @biomejs/biome | 2.5.8 | 2.6.11 | npm + biomejs.dev/blog | `npx biome ci`; newly-recommended rules fixed in the bump session. The `$schema` pin inside `biome.jsonc` moves with the version. CSS and HTML are **outside** `files.includes`, and the preset is `recommended` (no nursery) — so CSS-formatter and nursery-rule entries in a release cannot reach this repo |
| vitest + @vitest/coverage-v8 | 4.1.12 | 5.1.2 | npm + github.com/vitest-dev/vitest/releases | suites green |
| @playwright/test | 1.62.1 (exact) | 1.66.1 | npm + playwright.dev/docs/release-notes | e2e green; browser image bump may shift screenshots |
| @axe-core/playwright | 4.13.0 (exact) | 4.14.1 | npm + github.com/dequelabs/axe-core-npm/releases | new a11y findings triaged into the session, not silenced. The wrapper's version tracks the axe-core it bundles, so read **axe-core's** CHANGELOG for rule changes, not the wrapper's release notes |
| fake-indexeddb | 6.2.5 (exact) | 6.2.9 | npm | store unit tests green |
| @fontsource-variable/source-serif-4 | 5.3.0 (exact) | 5.3.2 | npm + github.com/fontsource/font-files | not code, but its **output ships**: `dist/fonts/` is copied from it. A bump is a font-file diff — check `check:dist` weight and that the copy plugin still finds the same filenames |
| browserslist-to-esbuild | 2.1.1 (exact) | 2.1.1 | npm + github.com/marcofugaro/browserslist-to-esbuild | derives the build target from `browserslist` (`vite.config.js:86`); a bump can silently move the target, so re-resolve it and compare against the platform table below |
| es-check | 9.6.4 (exact) | 9.9.2 | npm + github.com/yowainwright/es-check | enforces that target on the built bundle (`check:syntax`); pairs with the row above — bump them together when both move |
| Node | 24 (`.nvmrc`) | 24.19.0, line is LTS | nodejs.org/en/about/previous-releases | `.nvmrc` pins the major only, so it floats on the line — no drift row unless the line leaves LTS. Local + CI move together (CI reads `.nvmrc`); e2e re-run |
| npm | 12.0.1 (local, unpinned) | 12.0.2 | github.com/npm/cli/releases | **held unpinned** — see Holds |
| CI actions | checkout@v7, setup-node@v7, upload-artifact@v7 | v7.0.1 / v7.0.0 / v7.0.1 | github.com/actions/*/releases | pinned at the major, so patch releases are not drift; CI green |
| daisyUI skill pin | `skills-lock.json` hash **af4e257f…** | matches upstream `master` | github.com/saadeghi/daisyui (skills/) | follows the daisyui row, never checked alone. The skill declares `version: 5.7.x`, so it spans the whole 5.7 line — a patch bump inside it needs no skill change. `computedHash` is a plain sha256 of the raw `SKILL.md` — `sha256sum .claude/skills/daisyui/SKILL.md` reproduces it exactly, so the lock is verifiable without the installer |

### The daisyUI ritual is test-first

**Green e2e and front-end suites are the acceptance for a daisyUI bump.**
Do not open the changelog to pre-justify every rule of the built-CSS
diff: that analysis is the *debugging* step, and it is owed only when
something actually fails.

- **Normal path** — bump, rebuild, run the suites, check rule 3's theme
  count. Green: the session is accepted, and the CSS diff needs no
  line-by-line account.
- **Failure path** — a red spec, a visibly wrong render, or a theme count
  that moved. *Then* diff the built CSS against the previous build and
  trace each chunk to a changelog entry.

Rationale: daisyUI patch releases are CSS-only bug-fix batches — an
exhaustive trace of one patch span (5.7.9 → 5.7.16) found every chunk to
be a published fix and every no-diff entry a purged utility. The suites
already cover what a user would notice, including the a11y sweep and the
perf budgets. Paying for a full changelog reconciliation on every patch
buys certainty the tests already give.

This is deliberately **narrower than the generic dep ritual**, which
still holds elsewhere: an unexplained diff blocks a `dompurify`, `marked`
or `vite` session. Reopens if a daisyUI bump ever ships a behavior change
the suites miss — that would mean the guard net, not the ritual, is what
needs work (route it to `/audit tests`).

## Platform scope — browser APIs, JS language, targets

| Dimension | Current | Latest known | Source of truth | Notes |
|---|---|---|---|---|
| Browser-support policy | **Baseline *Widely available*** — `docs/architecture.md` §14.15 | — | web-platform-dx Baseline | §14.15 is the arbiter: *newly available* is a watch state, not a green light; no polyfills; `es2022` moves only when code wants the syntax |
| JS build target | **derived, never hardcoded**: `browserslistToEsbuild()` at `vite.config.js:86` reads the `browserslist` field of `package.json` | resolves to `chrome111, edge111, firefox128, ios16.4, safari16.4` | Baseline / caniuse per feature | there is no `es20xx` literal to edit — **the floor is the knob**. `npm run check:syntax` (`es-check checkBrowser … --checkFeatures`) enforces the same list on the built bundle. Raising the floor needs every target browser per the policy **and** syntax the code actually wants — nothing wants ES2023+ today. The CLI is unrelated: `vite.cli.config.js` targets `node24` |
| Adoptable platform features | n/a (watch) | **0 adoptable** of the 19 that went *widely available* up to the July 2026 Baseline digest (no August digest published) | Baseline monthly digests (web.dev/blog/baseline-digest-*) | Examined and rejected, with the reason each time: `URL.canParse()` — all 7 `new URL()` try/catch sites consume the parsed object, so it would double-parse; `Array.fromAsync()` — the two `for await` sites (`src/app.js:926`, `src/scenarios/step-controller.js:122`) consume each value as it arrives and accumulate nothing; CSS `rect()` — the one clip-path (`src/styles/app.css:746-761`) insets from the edges, which is what `inset()` already says. Watch: `contrast-color()` vs the `color-contrast` waiver (`docs/architecture.md:1190`) — re-confirmed *newly* available, low_date 2026-04-10, via api.webstatus.dev/v1/features/contrast-color |

## Recorded findings (unplanned — a run must plan or hold each)

*No unplanned findings.*

## Holds

Version gaps deliberately kept, with the user's validation and a
rationale; re-checked every run that the rationale still holds.

- **npm — unpinned**: the project takes whatever npm ships with the
  `.nvmrc` Node (24 → npm 12.x). No `engines`, no `packageManager`.
  Pinning a second toolchain version buys nothing for a library that
  consumers install rather than build, and it would add a drift row for
  every npm patch. Reopens if a build or `npm ci` ever breaks on an npm
  minor.

<!-- Template:
- **{row} — held at {version}**: {why not upgrading now beats upgrading;
  what event reopens the question}.
-->
