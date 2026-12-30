import { useMemo, useSyncExternalStore } from 'react'
import { type AppLocation, parseHash } from '../lib/urlState'

const listeners = new Set<() => void>()

function notify(): void {
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  if (listeners.size === 1) window.addEventListener('hashchange', notify)
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) window.removeEventListener('hashchange', notify)
  }
}

export function useLocation(): AppLocation {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash)
  return useMemo(() => parseHash(hash), [hash])
}

/**
 * Goes to a hash href. Filters and other in-place state changes pass
 * `replace` so they do not pile up in the back stack.
 */
export function navigate(href: string, options: { replace?: boolean } = {}): void {
  if (options.replace) window.location.replace(href)
  else window.location.assign(href)
  // The hash is already updated; do not wait for the hashchange event, which
  // arrives a task later and would let a fast second keypress act on stale state.
  notify()
}
