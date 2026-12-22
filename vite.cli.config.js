import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

export default defineConfig({
  build: {
    ssr: fileURLToPath(new URL('./scripts/cli.mjs', import.meta.url)),
    // Same Node major as .nvmrc.
    target: 'node24',
    emptyOutDir: false,
    minify: false,
    rollupOptions: {
      output: { format: 'es', entryFileNames: 'cli.js' },
    },
  },
})
