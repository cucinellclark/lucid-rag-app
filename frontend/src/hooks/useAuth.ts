import { useState, useEffect, useCallback } from 'react'

/** What the server's login protects (AUTH_MODE): nothing, data changes and
 * chat, or everything. The server decides and enforces it; this hook only
 * asks, so the page can show the login form where the API would refuse. */
export type AuthMode = 'off' | 'writes' | 'all'

interface AuthStatus {
  mode: AuthMode
  authenticated: boolean
}

export type LoginResult = { ok: true } | { ok: false; message: string }

async function readDetail(res: Response, fallback: string): Promise<string> {
  try {
    const body = (await res.json()) as { detail?: unknown }
    return typeof body.detail === 'string' ? body.detail : fallback
  } catch {
    return fallback
  }
}

export function useAuth() {
  const [status, setStatus] = useState<AuthStatus | null>(null)

  useEffect(() => {
    let cancelled = false
    fetch('/api/auth/status')
      .then((res) => (res.ok ? (res.json() as Promise<AuthStatus>) : Promise.reject(res)))
      // If the server cannot say, show the login: the API enforces it anyway.
      .catch((): AuthStatus => ({ mode: 'all', authenticated: false }))
      .then((s) => {
        if (!cancelled) setStatus(s)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const login = useCallback(async (password: string): Promise<LoginResult> => {
    let res: Response
    try {
      res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      })
    } catch {
      return { ok: false, message: 'Could not reach the server. Try again.' }
    }
    if (!res.ok) return { ok: false, message: await readDetail(res, 'Could not log in.') }
    setStatus((await res.json()) as AuthStatus)
    return { ok: true }
  }, [])

  const logout = useCallback(async () => {
    const res = await fetch('/api/auth/logout', { method: 'POST' })
    if (res.ok) setStatus((await res.json()) as AuthStatus)
  }, [])

  return {
    mode: status?.mode ?? null,
    isAuthenticated: status?.authenticated ?? false,
    login,
    logout,
  }
}
