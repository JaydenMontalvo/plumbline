import { useEffect, useSyncExternalStore } from 'react'
import type { Calibration, Comparison, Run, RunHeader } from '../types'
import { ApiError, request } from './client'

export type Resource<T> =
  | { status: 'loading' }
  | { status: 'ready'; data: T }
  | { status: 'error'; error: ApiError }

const LOADING: Resource<never> = { status: 'loading' }

const entries = new Map<string, Resource<unknown>>()
const inFlight = new Set<string>()
const listeners = new Set<() => void>()

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function settle(path: string, entry: Resource<unknown>): void {
  entries.set(path, entry)
  inFlight.delete(path)
  listeners.forEach((listener) => listener())
}

function load(path: string): void {
  if (entries.has(path) || inFlight.has(path)) return
  inFlight.add(path)
  request(path).then(
    (data) => settle(path, { status: 'ready', data }),
    (error: unknown) =>
      settle(path, {
        status: 'error',
        error: error instanceof ApiError ? error : new ApiError(null, String(error)),
      }),
  )
}

/** Drops failed requests so the next render retries them. */
export function retryFailed(): void {
  for (const [path, entry] of entries) {
    if (entry.status === 'error') entries.delete(path)
  }
  listeners.forEach((listener) => listener())
}

// Responses are trusted to match the documented contract; the cast is the one
// place where untyped JSON becomes a typed value.
function useApi<T>(path: string | null): Resource<T> {
  const entry = useSyncExternalStore(subscribe, () => (path === null ? undefined : entries.get(path)))
  useEffect(() => {
    if (path !== null && entry === undefined) load(path)
  }, [path, entry])
  return (entry as Resource<T> | undefined) ?? LOADING
}

export function useRuns(): Resource<RunHeader[]> {
  return useApi<RunHeader[]>('/runs')
}

export function useRun(id: string | null): Resource<Run> {
  return useApi<Run>(id ? `/runs/${encodeURIComponent(id)}` : null)
}

export function useComparison(baseline: string | null, candidate: string | null): Resource<Comparison> {
  const path =
    baseline && candidate
      ? `/compare?baseline=${encodeURIComponent(baseline)}&candidate=${encodeURIComponent(candidate)}`
      : null
  return useApi<Comparison>(path)
}

export function useCalibration(): Resource<Calibration> {
  return useApi<Calibration>('/calibration')
}
