import react from '@vitejs/plugin-react'
import { loadEnv } from 'vite'
import { defineConfig } from 'vitest/config'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', 'VITE_')
  const fixtures = mode === 'fixtures' || env.VITE_FIXTURES === '1'

  return {
    base: './',
    plugins: [react()],
    define: {
      'import.meta.env.VITE_FIXTURES': JSON.stringify(fixtures ? '1' : ''),
    },
    server: {
      proxy: { '/api': 'http://127.0.0.1:8347' },
    },
    test: {
      // The contrast test reads tokens.css as text.
      css: true,
    },
    build: {
      outDir: '../src/plumbline/viewer_dist',
      emptyOutDir: true,
    },
  }
})
