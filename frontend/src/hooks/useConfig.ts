import { useState, useEffect } from 'react'

export interface AppConfig {
  authEnabled: boolean
  ragEnabled: boolean
}

const defaults: AppConfig = {
  authEnabled: true,
  ragEnabled: true,
}

// Module-level cache so the fetch only happens once across all consumers
let cached: AppConfig | null = null
let fetchPromise: Promise<AppConfig> | null = null

function loadConfig(): Promise<AppConfig> {
  if (cached) return Promise.resolve(cached)
  if (!fetchPromise) {
    fetchPromise = fetch('/config.json')
      .then((res) => res.json())
      .then((json: Partial<AppConfig>) => {
        const resolved = { ...defaults, ...json }
        cached = resolved
        return resolved
      })
      .catch(() => {
        cached = defaults
        return defaults
      })
  }
  return fetchPromise
}

export function useConfig() {
  const [config, setConfig] = useState<AppConfig | null>(cached)

  useEffect(() => {
    if (cached) {
      setConfig(cached)
      return
    }
    loadConfig().then(setConfig)
  }, [])

  return config
}
