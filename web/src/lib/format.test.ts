import { describe, expect, it } from 'vitest'
import {
  formatAge,
  formatCoefficient,
  formatCost,
  formatDuration,
  formatMetricDelta,
  formatMetricInterval,
  formatMetricValue,
  formatPValue,
  formatPercent,
  formatPoints,
  formatPointsInterval,
  formatSignedPoints,
  formatTimestamp,
  plural,
  shortHash,
  shortRunId,
} from './format'

describe('percent and points', () => {
  it('formats ratios as percent', () => {
    expect(formatPercent(0.825)).toBe('82.5%')
    expect(formatPercent(1)).toBe('100.0%')
    expect(formatPercent(0.5, 0)).toBe('50%')
  })

  it('formats points with a typographic minus and no negative zero', () => {
    expect(formatPoints(0.065)).toBe('6.5')
    expect(formatSignedPoints(0.065)).toBe('+6.5')
    expect(formatSignedPoints(-0.065)).toBe('\u22126.5')
    expect(formatSignedPoints(0)).toBe('0.0')
    expect(formatSignedPoints(-0.0001)).toBe('0.0')
  })

  it('formats intervals', () => {
    expect(formatPointsInterval([0.021, 0.11])).toBe('2.1 to 11.0')
  })
})

describe('formatCoefficient', () => {
  it('uses two decimals and a typographic minus', () => {
    expect(formatCoefficient(0.7573)).toBe('0.76')
    expect(formatCoefficient(-0.123)).toBe('\u22120.12')
    expect(formatCoefficient(-0.001)).toBe('0.00')
  })
})

describe('formatDuration', () => {
  it('picks a unit by size', () => {
    expect(formatDuration(0)).toBe('0 ms')
    expect(formatDuration(842.4)).toBe('842 ms')
    expect(formatDuration(1240)).toBe('1.24 s')
    expect(formatDuration(59_990)).toBe('59.99 s')
    expect(formatDuration(125_000)).toBe('2 m 05 s')
  })
})

describe('formatCost', () => {
  it('uses more digits for sub-dollar amounts', () => {
    expect(formatCost(0.0412)).toBe('$0.0412')
    expect(formatCost(12.5)).toBe('$12.50')
    expect(formatCost(0)).toBe('$0.00')
  })

  it('says when the provider did not report a cost', () => {
    expect(formatCost(null)).toBe('n/a')
  })
})

describe('formatAge', () => {
  const now = new Date('2026-12-30T12:00:00Z')
  const cases: [string, string][] = [
    ['2026-12-30T11:59:18Z', '42s'],
    ['2026-12-30T11:55:00Z', '5m'],
    ['2026-12-30T09:00:00Z', '3h'],
    ['2026-12-28T10:15:44Z', '2d'],
    ['2026-12-17T12:00:00Z', '13d'],
    ['2026-11-18T12:00:00Z', '6w'],
    ['2025-06-01T12:00:00Z', '1y'],
  ]

  it.each(cases)('%s is %s old', (iso, expected) => {
    expect(formatAge(iso, now)).toBe(expected)
  })

  it('never goes negative for clocks that disagree', () => {
    expect(formatAge('2026-12-30T12:00:05Z', now)).toBe('0s')
  })
})

describe('identifiers and timestamps', () => {
  it('shortens run ids to their random suffix', () => {
    expect(shortRunId('r_20261228_101544_fcf2e6')).toBe('fcf2e6')
    expect(shortRunId('custom')).toBe('custom')
  })

  it('shortens hashes to seven characters', () => {
    expect(shortHash('3fa9c2d1e0b47788')).toBe('3fa9c2d')
  })

  it('prints timestamps in UTC', () => {
    expect(formatTimestamp('2026-12-28T10:15:44Z')).toBe('2026-12-28 10:15 UTC')
    expect(formatTimestamp('not a date')).toBe('not a date')
  })
})

describe('formatPValue', () => {
  it('floors very small values and handles missing ones', () => {
    expect(formatPValue(0.0041)).toBe('0.004')
    expect(formatPValue(0.0002)).toBe('<0.001')
    expect(formatPValue(1)).toBe('1.000')
    expect(formatPValue(null)).toBe('n/a')
  })
})

describe('metric formatting', () => {
  it('formats values by unit', () => {
    expect(formatMetricValue(0.895, 'ratio')).toBe('89.5%')
    expect(formatMetricValue(13, 'count')).toBe('13')
    expect(formatMetricValue(912.3, 'ms')).toBe('912 ms')
    expect(formatMetricValue(0.0412, 'usd')).toBe('$0.0412')
  })

  it('formats signed deltas by unit', () => {
    expect(formatMetricDelta(-0.145, 'ratio')).toBe('\u221214.5 pts')
    expect(formatMetricDelta(4, 'count')).toBe('+4')
    expect(formatMetricDelta(-120.4, 'ms')).toBe('\u2212120 ms')
    expect(formatMetricDelta(1310, 'ms')).toBe('+1.31 s')
    expect(formatMetricDelta(0.0021, 'usd')).toBe('+$0.0021')
    expect(formatMetricDelta(-0.0021, 'usd')).toBe('\u2212$0.0021')
  })

  it('formats intervals, or says there is none', () => {
    expect(formatMetricInterval([-0.255, -0.04], 'ratio')).toBe('\u221225.5 to \u22124.0')
    expect(formatMetricInterval(null, 'ms')).toBe('n/a')
  })
})

describe('plural', () => {
  it('agrees with the count', () => {
    expect(plural(1, 'case')).toBe('1 case')
    expect(plural(0, 'case')).toBe('0 cases')
    expect(plural(1200, 'run')).toBe('1,200 runs')
  })
})
