import { describe, expect, it } from 'vitest'
import {
  buildHref,
  caseHref,
  compareHref,
  decodeCaseState,
  decodeCompareState,
  decodeRunState,
  decodeRunsState,
  matchRoute,
  parseHash,
  runHref,
  runsHref,
} from './urlState'

const queryOf = (href: string) => parseHash(href).query

describe('parseHash', () => {
  it('splits path and query', () => {
    const location = parseHash('#/compare?baseline=a&candidate=b')
    expect(location.path).toBe('/compare')
    expect(location.query.get('baseline')).toBe('a')
    expect(location.query.get('candidate')).toBe('b')
  })

  it('treats an empty hash as the root', () => {
    expect(parseHash('').path).toBe('/')
    expect(parseHash('#').path).toBe('/')
  })
})

describe('buildHref', () => {
  it('omits empty values and encodes the rest', () => {
    expect(buildHref('/', { q: '', sel: null, sort: undefined })).toBe('#/')
    expect(buildHref('/', { q: 'haiku v2' })).toBe('#/?q=haiku+v2')
    expect(buildHref('/x', { n: 0 })).toBe('#/x?n=0')
  })
})

describe('matchRoute', () => {
  it('matches every screen', () => {
    expect(matchRoute('/')).toEqual({ name: 'runs' })
    expect(matchRoute('/compare')).toEqual({ name: 'compare' })
    expect(matchRoute('/calibration')).toEqual({ name: 'calibration' })
    expect(matchRoute('/runs/r_1')).toEqual({ name: 'run', runId: 'r_1' })
    expect(matchRoute('/runs/r_1/cases/refund-late-delivery')).toEqual({
      name: 'case',
      runId: 'r_1',
      caseId: 'refund-late-delivery',
    })
  })

  it('decodes ids', () => {
    expect(matchRoute('/runs/r_1/cases/a%20b%2Fc')).toEqual({ name: 'case', runId: 'r_1', caseId: 'a b/c' })
  })

  it('rejects unknown paths', () => {
    expect(matchRoute('/nope')).toEqual({ name: 'not-found' })
    expect(matchRoute('/runs')).toEqual({ name: 'not-found' })
    expect(matchRoute('/runs/r_1/cases')).toEqual({ name: 'not-found' })
  })
})

describe('runs state', () => {
  it('has sensible defaults', () => {
    expect(decodeRunsState(new URLSearchParams())).toEqual({ q: '', sort: 'created', dir: 'desc', selected: [] })
    expect(runsHref({ q: '', sort: 'created', dir: 'desc', selected: [] })).toBe('#/')
  })

  it('round-trips', () => {
    const state = { q: 'sonnet v2', sort: 'pass_rate', dir: 'asc', selected: ['r_a', 'r_b'] } as const
    expect(decodeRunsState(queryOf(runsHref({ ...state, selected: [...state.selected] })))).toEqual(state)
  })

  it('falls back on values it does not know', () => {
    const state = decodeRunsState(new URLSearchParams('sort=bogus&dir=sideways'))
    expect(state.sort).toBe('created')
    expect(state.dir).toBe('desc')
  })
})

describe('compare state', () => {
  it('round-trips', () => {
    const state = { baseline: 'r_a', candidate: 'r_b', status: 'regressed', tag: 'multilingual' } as const
    expect(decodeCompareState(queryOf(compareHref(state)))).toEqual(state)
  })

  it('leaves default filters out of the link', () => {
    expect(compareHref({ baseline: 'r_a', candidate: 'r_b', status: 'all', tag: '' })).toBe(
      '#/compare?baseline=r_a&candidate=r_b',
    )
  })
})

describe('run state', () => {
  it('round-trips', () => {
    const state = { filter: 'flaky', tag: 'billing' } as const
    const location = parseHash(runHref('r_a', state))
    expect(location.path).toBe('/runs/r_a')
    expect(decodeRunState(location.query)).toEqual(state)
  })

  it('defaults to all cases', () => {
    expect(runHref('r_a')).toBe('#/runs/r_a')
    expect(decodeRunState(new URLSearchParams('filter=bogus'))).toEqual({ filter: 'all', tag: '' })
  })
})

describe('case state', () => {
  it('round-trips a comparison view', () => {
    const state = { vs: 'r_base', trial: 3, vsTrial: 1, view: 'split' } as const
    const location = parseHash(caseHref('r_cand', 'refund-late-delivery', state))
    expect(matchRoute(location.path)).toEqual({ name: 'case', runId: 'r_cand', caseId: 'refund-late-delivery' })
    expect(decodeCaseState(location.query)).toEqual(state)
  })

  it('drops comparison-only state without a baseline', () => {
    expect(caseHref('r_a', 'c1', { trial: 2, vsTrial: 4, view: 'split' })).toBe('#/runs/r_a/cases/c1?trial=2')
    expect(caseHref('r_a', 'c1')).toBe('#/runs/r_a/cases/c1')
  })

  it('ignores trial indexes that are not whole numbers', () => {
    expect(decodeCaseState(new URLSearchParams('trial=-1&vtrial=abc')).trial).toBe(0)
    expect(decodeCaseState(new URLSearchParams('trial=1.5')).trial).toBe(0)
  })

  it('encodes ids that contain reserved characters', () => {
    const location = parseHash(caseHref('r_a', 'a b/c?d'))
    expect(matchRoute(location.path)).toEqual({ name: 'case', runId: 'r_a', caseId: 'a b/c?d' })
  })
})
