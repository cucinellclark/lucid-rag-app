import path from 'node:path'
import type { IncomingMessage } from 'node:http'
import type { TLSSocket } from 'node:tls'
import { defineConfig, loadEnv, type ProxyOptions } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // Ports come from the repo-root .env (WEB_PORT, API_PORT), or the environment,
  // so several checkouts can run side by side. Only these two values are read
  // here; nothing from .env reaches the browser bundle (that needs a VITE_ prefix).
  const env = loadEnv(mode, path.resolve(__dirname, '..'), '')
  const webPort = Number(env.WEB_PORT || 8010)
  const apiTarget = `http://localhost:${Number(env.API_PORT || 8013)}`

  // Tell the backend who the visitor is and whether they came over HTTPS.
  // Without this, uvicorn sees every request as http from 127.0.0.1, so all
  // visitors share one chat and login rate-limit count and the session cookie
  // misses its Secure flag. Uvicorn trusts these headers only from
  // FORWARDED_ALLOW_IPS (127.0.0.1 by default, i.e. from this proxy).
  // X-Forwarded-For: keep what an upstream proxy (tunnel, nginx) sent and append
  // the address that connected here; uvicorn takes the rightmost untrusted one,
  // so a value a visitor makes up on the left is ignored.
  // X-Forwarded-Proto: uvicorn accepts one value only, so pass the first.
  const forwardClient = (req: IncomingMessage): Record<string, string> => {
    const first = (h: string | string[] | undefined) =>
      (Array.isArray(h) ? h[0] : h)?.split(',')[0]?.trim() || ''
    const peer = req.socket.remoteAddress ?? ''
    const prior = req.headers['x-forwarded-for']
    const chain = [Array.isArray(prior) ? prior.join(', ') : prior, peer].filter(Boolean).join(', ')
    const proto =
      first(req.headers['x-forwarded-proto']) || ((req.socket as TLSSocket).encrypted ? 'https' : 'http')
    return { 'x-forwarded-for': chain, 'x-forwarded-proto': proto }
  }
  const api: ProxyOptions = {
    target: apiTarget,
    configure: (proxy) => {
      proxy.on('proxyReq', (proxyReq, req) => {
        for (const [name, value] of Object.entries(forwardClient(req))) proxyReq.setHeader(name, value)
      })
    },
  }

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
      },
    },
  }
})
