import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  ASSET_CREDIT_PACKAGES,
  BUNDLED_CREDITS,
  CSS_CREDIT_PACKAGES,
  PROJECT_LICENSE,
  TRANSITIVE_CREDIT_PACKAGES,
} from '../src/credits.js'

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
const lock = JSON.parse(readFileSync(new URL('../package-lock.json', import.meta.url), 'utf8'))
const licenseText = readFileSync(new URL('../LICENSE', import.meta.url), 'utf8')

const byPackage = new Map(BUNDLED_CREDITS.map((credit) => [credit.pkg, credit]))

describe('bundled credits', () => {
  it('credits every runtime dependency at its pinned version', () => {
    for (const [name, version] of Object.entries(pkg.dependencies)) {
      expect(byPackage.get(name), `${name} is bundled but not credited`).toBeDefined()
      expect(byPackage.get(name).version, `${name} version`).toBe(version)
    }
  })

  it('credits the CSS libraries and static assets shipped in dist/', () => {
    for (const name of [...CSS_CREDIT_PACKAGES, ...ASSET_CREDIT_PACKAGES]) {
      expect(byPackage.get(name), `${name} ships in dist/ but is not credited`).toBeDefined()
      expect(byPackage.get(name).version, `${name} version`).toBe(pkg.devDependencies[name])
    }
  })

  it('credits what a runtime dependency bundles, at the version the lockfile resolved', () => {
    for (const name of TRANSITIVE_CREDIT_PACKAGES) {
      const locked = lock.packages[`node_modules/${name}`]
      expect(locked, `${name} is not installed`).toBeDefined()
      expect(locked.dev, `${name} is a dev-only package`).toBeFalsy()
      expect(byPackage.get(name), `${name} ships in dist/ but is not credited`).toBeDefined()
      expect(byPackage.get(name).version, `${name} version`).toBe(locked.version)
    }
  })

  it('credits nothing that does not ship', () => {
    const shipped = new Set([
      ...Object.keys(pkg.dependencies),
      ...CSS_CREDIT_PACKAGES,
      ...ASSET_CREDIT_PACKAGES,
      ...TRANSITIVE_CREDIT_PACKAGES,
    ])
    for (const credit of BUNDLED_CREDITS)
      expect(shipped.has(credit.pkg), `${credit.pkg} does not ship`).toBe(true)
  })

  it('gives every entry a name, an SPDX license and a followable link', () => {
    const ids = new Set()
    for (const credit of BUNDLED_CREDITS) {
      expect(credit.name).toBeTruthy()
      expect(credit.license).toMatch(/^[A-Za-z0-9.\-+ ()]+$/)
      expect(credit.url).toMatch(/^https:\/\//)
      expect(ids.has(credit.id), `duplicate id ${credit.id}`).toBe(false)
      ids.add(credit.id)
    }
  })
})

describe('project license notice', () => {
  it('states the same license as package.json', () => {
    expect(PROJECT_LICENSE.spdx).toBe(pkg.license)
  })

  it('reproduces the copyright line of LICENSE', () => {
    expect(licenseText).toContain(PROJECT_LICENSE.copyright)
  })
})
