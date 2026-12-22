import { fileURLToPath } from 'node:url'
import browserslistToEsbuild from 'browserslist-to-esbuild'
import { defineConfig } from 'vite'

export default defineConfig({
  build: {
    target: browserslistToEsbuild(),
    emptyOutDir: false,
    lib: {
      entry: fileURLToPath(new URL('./src/openapi/read-document.js', import.meta.url)),
      formats: ['es'],
      fileName: () => 'read-document.js',
    },
    rollupOptions: { output: { codeSplitting: false } },
  },
})
