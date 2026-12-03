import path from 'node:path'
import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // Ports come from the repo-root .env (WEB_PORT, API_PORT), or the environment,
  // so several checkouts can run side by side. Only these two values are read
  // here; nothing from .env reaches the browser bundle (that needs a VITE_ prefix).
  const env = loadEnv(mode, path.resolve(__dirname, '..'), '')
  const webPort = Number(env.WEB_PORT || 8010)
  const api = `http://localhost:${Number(env.API_PORT || 8013)}`

  return {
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
      port: webPort,
      // Fail instead of drifting to the next free port, which may belong to
      // another instance.
      strictPort: true,
      host: true,
      allowedHosts: true,
      cors: true,
      proxy: {
        '/api': api,
        '/graph': api,
        '/static': api,
        '/v1': api,
        '/llm-api': api,
      },
    },
  }
})
