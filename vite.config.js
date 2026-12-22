import { cpSync, existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import browserslistToEsbuild from 'browserslist-to-esbuild'
import { defineConfig } from 'vite'
import { AUDIT_STRING, catalogSlice } from './scripts/catalog-slice.mjs'

function copyI18n() {
  return {
    name: 'copy-i18n',
    closeBundle() {
      const src = fileURLToPath(new URL('./i18n', import.meta.url))
      const dest = fileURLToPath(new URL('./dist/i18n', import.meta.url))
      if (existsSync(src)) cpSync(src, dest, { recursive: true })
    },
  }
}

// Copied by hand: Vite's lib mode would inline the woff2 into app.css as base64.
const FONT_FILE = 'source-serif-4-latin-wght-normal.woff2'
const FONT_SRC = `./node_modules/@fontsource-variable/source-serif-4/files/${FONT_FILE}`
function displayFont() {
  return {
    name: 'display-font',
    configureServer(server) {
      server.middlewares.use(`/fonts/${FONT_FILE}`, (_req, res) => {
        res.setHeader('content-type', 'font/woff2')
        res.setHeader('cache-control', 'no-cache')
        res.end(readFileSync(fileURLToPath(new URL(FONT_SRC, import.meta.url))))
      })
    },
    closeBundle() {
      const dest = fileURLToPath(new URL(`./dist/fonts/${FONT_FILE}`, import.meta.url))
      cpSync(fileURLToPath(new URL(FONT_SRC, import.meta.url)), dest)
    },
  }
}

function demoServiceWorker() {
  return {
    name: 'demo-service-worker',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/demo/mock-sw.js', (_req, res) => {
        res.setHeader('content-type', 'text/javascript; charset=utf-8')
        res.setHeader('service-worker-allowed', '/')
        res.setHeader('cache-control', 'no-cache')
        res.end(readFileSync(fileURLToPath(new URL('./demo/mock-sw.js', import.meta.url))))
      })
    },
  }
}

const pkg = JSON.parse(
  readFileSync(fileURLToPath(new URL('./package.json', import.meta.url)), 'utf8'),
)

export default defineConfig({
  plugins: [
    tailwindcss(),
    copyI18n(),
    displayFont(),
    demoServiceWorker(),
    catalogSlice((key) => !AUDIT_STRING(key)),
  ],
  define: {
    __APP_NAME__: JSON.stringify(pkg.name),
    __APP_VERSION__: JSON.stringify(pkg.version),
    __APP_HOMEPAGE__: JSON.stringify(pkg.homepage ?? null),
    __APP_BUGS__: JSON.stringify(pkg.bugs?.url ?? null),
  },
  build: {
    target: browserslistToEsbuild(),
    lib: {
      entry: fileURLToPath(new URL('./src/app.js', import.meta.url)),
      formats: ['es'],
      fileName: () => 'app.js',
      cssFileName: 'app',
    },
    rollupOptions: {
      external: ['undici'],
      output: { codeSplitting: false },
    },
  },
})
