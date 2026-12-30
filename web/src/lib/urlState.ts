// All view state lives in the URL hash so any view can be linked.
// A location looks like "#/compare?baseline=..&candidate=..&status=regressed".
// Hash routing keeps deep links working when the built viewer is served from
// any path with relative asset URLs.

import type { CaseStatus } from '../types'

export interface AppLocation {
  path: string
  query: URLSearchParams
}

export type Route =
  | { name: 'runs' }
  | { name: 'compare' }
  | { name: 'run'; runId: string }
  | { name: 'case'; runId: string; caseId: string }
  | { name: 'calibration' }
  | { name: 'not-found' }

export function parseHash(hash: string): AppLocation {
  const raw = hash.replace(/^#/, '')
  const queryStart = raw.indexOf('?')
  const path = queryStart === -1 ? raw : raw.slice(0, queryStart)
  const query = new URLSearchParams(queryStart === -1 ? '' : raw.slice(queryStart + 1))
  return { path: path.startsWith('/') ? path : `/${path}`, query }
}

type QueryValue = string | number | null | undefined

/** Builds a hash href. Null, undefined and empty values are left out. */
export function buildHref(path: string, query: Record<string, QueryValue> = {}): string {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query)) {
    if (value !== null && value !== undefined && value !== '') params.set(key, String(value))
  }
  const search = params.toString()
  return `#${path}${search ? `?${search}` : ''}`
}

export function matchRoute(path: string): Route {
  const parts = path.split('/').filter(Boolean).map(decodeURIComponent)
  const [first, second, third, fourth] = parts
  if (parts.length === 0) return { name: 'runs' }
  if (parts.length === 1 && first === 'compare') return { name: 'compare' }
  if (parts.length === 1 && first === 'calibration') return { name: 'calibration' }
  if (first === 'runs' && second !== undefined) {
    if (parts.length === 2) return { name: 'run', runId: second }
    if (parts.length === 4 && third === 'cases' && fourth !== undefined) {
      return { name: 'case', runId: second, caseId: fourth }
    }
  }
  return { name: 'not-found' }
}

function oneOf<T extends string>(value: string | null, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback
}

function index(value: string | null): number {
  const parsed = Number(value)
  return value !== null && Number.isInteger(parsed) && parsed >= 0 ? parsed : 0
}

// Runs -----------------------------------------------------------------------

export const RUN_SORT_KEYS = [
  'created',
  'suite',
  'variant',
  'model',
  'pass_rate',
  'reliability',
  'flaky',
  'errors',
  'latency',
  'cost',
] as const

export type RunSortKey = (typeof RUN_SORT_KEYS)[number]
export type SortDirection = 'asc' | 'desc'

export interface RunsState {
  q: string
  sort: RunSortKey
  dir: SortDirection
  selected: string[]
}

export function decodeRunsState(query: URLSearchParams): RunsState {
  return {
    q: query.get('q') ?? '',
    sort: oneOf(query.get('sort'), RUN_SORT_KEYS, 'created'),
    dir: oneOf(query.get('dir'), ['asc', 'desc'], 'desc'),
    selected: (query.get('sel') ?? '').split(',').filter(Boolean),
  }
}

export function runsHref(state: RunsState): string {
  const defaultSort = state.sort === 'created' && state.dir === 'desc'
  return buildHref('/', {
    q: state.q,
    sort: defaultSort ? null : state.sort,
    dir: defaultSort ? null : state.dir,
    sel: state.selected.join(','),
  })
}

// Compare --------------------------------------------------------------------

export const STATUS_FILTERS = ['all', 'regressed', 'improved', 'unchanged'] as const
export type StatusFilter = 'all' | CaseStatus

export interface CompareState {
  baseline: string
  candidate: string
  status: StatusFilter
  tag: string
}

export function decodeCompareState(query: URLSearchParams): CompareState {
  return {
    baseline: query.get('baseline') ?? '',
    candidate: query.get('candidate') ?? '',
    status: oneOf(query.get('status'), STATUS_FILTERS, 'all'),
    tag: query.get('tag') ?? '',
  }
}

export function compareHref(state: CompareState): string {
  return buildHref('/compare', {
    baseline: state.baseline,
    candidate: state.candidate,
    status: state.status === 'all' ? null : state.status,
    tag: state.tag,
  })
}

// Run detail -----------------------------------------------------------------

export const CASE_FILTERS = ['all', 'failing', 'flaky', 'errors'] as const
export type CaseFilter = (typeof CASE_FILTERS)[number]

export interface RunState {
  filter: CaseFilter
  tag: string
}

export function decodeRunState(query: URLSearchParams): RunState {
  return {
    filter: oneOf(query.get('filter'), CASE_FILTERS, 'all'),
    tag: query.get('tag') ?? '',
  }
}

export function runHref(runId: string, state: RunState = { filter: 'all', tag: '' }): string {
  return buildHref(`/runs/${encodeURIComponent(runId)}`, {
    filter: state.filter === 'all' ? null : state.filter,
    tag: state.tag,
  })
}

// Case detail ----------------------------------------------------------------

export const DIFF_VIEWS = ['inline', 'split'] as const
export type DiffView = (typeof DIFF_VIEWS)[number]

export interface CaseState {
  /** Baseline run id when the case is opened from a comparison. */
  vs: string
  /** Selected trial of the run in the path. Zero-based. */
  trial: number
  /** Selected trial of the `vs` run. Zero-based. */
  vsTrial: number
  view: DiffView
}

export function decodeCaseState(query: URLSearchParams): CaseState {
  return {
    vs: query.get('vs') ?? '',
    trial: index(query.get('trial')),
    vsTrial: index(query.get('vtrial')),
    view: oneOf(query.get('view'), DIFF_VIEWS, 'inline'),
  }
}

export function caseHref(runId: string, caseId: string, state: Partial<CaseState> = {}): string {
  return buildHref(`/runs/${encodeURIComponent(runId)}/cases/${encodeURIComponent(caseId)}`, {
    vs: state.vs,
    trial: state.trial ? state.trial : null,
    vtrial: state.vs && state.vsTrial ? state.vsTrial : null,
    view: state.vs && state.view === 'split' ? 'split' : null,
  })
}

export function calibrationHref(): string {
  return buildHref('/calibration')
}
