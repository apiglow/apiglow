import { describe, expect, it } from 'vitest'
import { previewPort } from '../scripts/preview-port.mjs'

const worktree = (n) => previewPort({ root: `/src/apiglow-wt/${n}/`, linked: true })

describe('previewPort', () => {
  it('keeps 4173 for the main checkout', () => {
    expect(previewPort({ root: '/src/apiglow/', linked: false })).toBe(4173)
  })

  it('gives each linked worktree a stable port of its own', () => {
    const ports = [1, 2, 3, 4, 5, 6, 7, 8].map(worktree)
    expect(new Set(ports).size).toBe(ports.length)
    expect([1, 2, 3, 4, 5, 6, 7, 8].map(worktree)).toEqual(ports)
    for (const port of ports) {
      expect(port).toBeGreaterThanOrEqual(20000)
      expect(port).toBeLessThan(30000)
    }
  })

  it('obeys an explicit PORT everywhere', () => {
    expect(previewPort({ root: '/src/apiglow/', linked: false, explicit: '5000' })).toBe(5000)
    expect(previewPort({ root: '/src/apiglow-wt/1/', linked: true, explicit: '5000' })).toBe(5000)
  })
})
