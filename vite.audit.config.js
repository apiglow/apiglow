import { fileURLToPath } from 'node:url'
import browserslistToEsbuild from 'browserslist-to-esbuild'
import { defineConfig } from 'vite'
import { AUDIT_STRING, catalogSlice } from './scripts/catalog-slice.mjs'

export default defineConfig({
  plugins: [catalogSlice(AUDIT_STRING)],
  build: {
    target: browserslistToEsbuild(),
    emptyOutDir: false,
    lib: {
      entry: fileURLToPath(new URL('./src/audit.js', import.meta.url)),
      formats: ['es'],
      fileName: () => 'audit.js',
    },
    rollupOptions: { output: { codeSplitting: false } },
  },
})
