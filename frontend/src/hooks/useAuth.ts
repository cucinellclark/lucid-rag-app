import { useState, useCallback, useEffect } from 'react'

const AUTH_KEY = 'lucid_auth'
const PASSWORD_HASH =
  '23e6580eace0c3c4a16931fe7b044f1797ffb004e9fa3e9cb735557a635208f9'
const TTL_MS = 24 * 60 * 60 * 1000 // 24 hours

interface AuthToken {
  token: string
  expiry: number
}

interface AppConfig {
  authEnabled: boolean
}

function isTokenValid(): boolean {
  try {
    const raw = localStorage.getItem(AUTH_KEY)
    if (!raw) return false
    const parsed: AuthToken = JSON.parse(raw)
    return parsed.expiry > Date.now()
  } catch {
    return false
  }
}

function generateToken(): string {
  return Math.random().toString(36).substring(2) + Date.now().toString(36)
}

async function sha256(message: string): Promise<string> {
  const encoded = new TextEncoder().encode(message)
  const buffer = await crypto.subtle.digest('SHA-256', encoded)
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

export function useAuth() {
  const [authEnabled, setAuthEnabled] = useState<boolean | null>(null)
  const [isAuthenticated, setIsAuthenticated] = useState(isTokenValid)

  useEffect(() => {
    fetch('/config.json')
      .then((res) => res.json())
      .then((config: AppConfig) => {
        setAuthEnabled(config.authEnabled ?? true)
      })
      .catch(() => {
        // If config can't be loaded, default to auth enabled
        setAuthEnabled(true)
      })
  }, [])

  const login = useCallback(async (password: string): Promise<boolean> => {
    const hash = await sha256(password)
    if (hash !== PASSWORD_HASH) return false
    const token: AuthToken = {
      token: generateToken(),
      expiry: Date.now() + TTL_MS,
    }
    localStorage.setItem(AUTH_KEY, JSON.stringify(token))
    setIsAuthenticated(true)
    return true
  }, [])

  const logout = useCallback(() => {
    localStorage.removeItem(AUTH_KEY)
    setIsAuthenticated(false)
  }, [])

  return { isAuthenticated, authEnabled, login, logout }
}
