import { readFileSync } from 'node:fs'
import { defineConfig } from 'vitest/config'

const pkg = JSON.parse(readFileSync(new URL('package.json', import.meta.url), 'utf8'))

export default defineConfig({
  define: {
    __APP_NAME__: JSON.stringify(pkg.name),
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  test: {
    include: ['tests/**/*.test.js'],
    setupFiles: ['fake-indexeddb/auto'],
    coverage: {
      include: [
        'src/audit/**',
        'src/env/**',
        'src/export/**',
        'src/i18n/**',
        'src/import/**',
        'src/openapi/**',
        'src/scenarios/**',
        'src/search/**',
        'src/storage/**',
        'src/router.js',
        'src/specs.js',
      ],
      reporter: ['text-summary', 'html'],
    },
  },
})
