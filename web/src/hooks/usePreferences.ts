import { useCallback, useEffect, useState } from 'react'

export type Theme = 'light' | 'dark'
export type Density = 'compact' | 'comfortable'

export interface Preferences {
  theme: Theme
  density: Density
  toggleTheme: () => void
  toggleDensity: () => void
}

const THEME_KEY = 'plumbline.theme'
const DENSITY_KEY = 'plumbline.density'
const DARK_QUERY = '(prefers-color-scheme: dark)'

function stored<T extends string>(key: string, allowed: readonly T[]): T | null {
  try {
    const value = window.localStorage.getItem(key)
    return allowed.includes(value as T) ? (value as T) : null
  } catch {
    return null
  }
}

function store(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value)
  } catch {
    // Storage can be unavailable (private mode); the choice then lasts for the session.
  }
}

function systemTheme(): Theme {
  return window.matchMedia(DARK_QUERY).matches ? 'dark' : 'light'
}

export function initialTheme(): Theme {
  return stored(THEME_KEY, ['light', 'dark']) ?? systemTheme()
}

export function initialDensity(): Density {
  return stored(DENSITY_KEY, ['compact', 'comfortable']) ?? 'compact'
}

/** Applied before first paint from main.tsx, then kept in sync by usePreferences. */
export function applyPreferences(theme: Theme, density: Density): void {
  document.documentElement.dataset.theme = theme
  document.documentElement.dataset.density = density
}

export function usePreferences(): Preferences {
  const [theme, setTheme] = useState<Theme>(initialTheme)
  const [density, setDensity] = useState<Density>(initialDensity)

  useEffect(() => {
    applyPreferences(theme, density)
  }, [theme, density])

  // Follow the system theme until the user picks one explicitly.
  useEffect(() => {
    const media = window.matchMedia(DARK_QUERY)
    const onChange = () => {
      if (stored(THEME_KEY, ['light', 'dark']) === null) setTheme(systemTheme())
    }
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [])

  const toggleTheme = useCallback(() => {
    const next = theme === 'dark' ? 'light' : 'dark'
    store(THEME_KEY, next)
    setTheme(next)
  }, [theme])

  const toggleDensity = useCallback(() => {
    const next = density === 'compact' ? 'comfortable' : 'compact'
    store(DENSITY_KEY, next)
    setDensity(next)
  }, [density])

  return { theme, density, toggleTheme, toggleDensity }
}
