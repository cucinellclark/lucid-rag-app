import path from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  // Keep PostCSS from walking above this app. /home is an automount, and that
  // walk fails by trying to open /home/package.json.
  css: {
    postcss: {
      plugins: [],
    },
  },
  server: {
    port: 8010,
    host: true,
    allowedHosts: true,
    cors: true,
    proxy: {
      '/api': 'http://localhost:8040',
      '/graph': 'http://localhost:8040',
      '/static': 'http://localhost:8040',
      '/v1': 'http://localhost:8040',
      '/llm-api': 'http://localhost:8040',
    },
  },
})
