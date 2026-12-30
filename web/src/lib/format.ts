import type { Interval, MetricUnit } from '../types'

const MINUS = '\u2212'

function fixed(value: number, digits: number): string {
  const text = Math.abs(value).toFixed(digits)
  // Avoid "-0.0" for values that round to zero.
  return value < 0 && Number(text) !== 0 ? MINUS + text : text
}

function signed(value: number, digits: number): string {
  const text = fixed(value, digits)
  return value > 0 && Number(text) !== 0 ? `+${text}` : text
}

/** 0.825 becomes "82.5%". */
export function formatPercent(ratio: number, digits = 1): string {
  return `${fixed(ratio * 100, digits)}%`
}

/** A ratio expressed in percentage points without a sign: 0.065 becomes "6.5". */
export function formatPoints(ratio: number, digits = 1): string {
  return fixed(ratio * 100, digits)
}

/** A ratio difference in percentage points with a sign: -0.065 becomes "−6.5". */
export function formatSignedPoints(ratio: number, digits = 1): string {
  return signed(ratio * 100, digits)
}

export function formatPointsInterval([low, high]: Interval): string {
  return `${formatPoints(low)} to ${formatPoints(high)}`
}

/** A unitless coefficient such as kappa: -0.123 becomes "−0.12". */
export function formatCoefficient(value: number): string {
  return fixed(value, 2)
}

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} ms`
  if (ms < 60_000) return `${(ms / 1000).toFixed(2)} s`
  const minutes = Math.floor(ms / 60_000)
  const seconds = Math.round((ms % 60_000) / 1000)
  return `${minutes} m ${String(seconds).padStart(2, '0')} s`
}

export function formatCost(usd: number | null): string {
  if (usd === null) return 'n/a'
  if (usd === 0) return '$0.00'
  return `$${usd.toFixed(Math.abs(usd) < 1 ? 4 : 2)}`
}

export function formatCount(value: number): string {
  return value.toLocaleString('en-US')
}

/** Compact age such as "42s", "5m", "3h", "2d", "6w" or "1y". */
export function formatAge(iso: string, now: Date = new Date()): string {
  const seconds = Math.max(0, Math.floor((now.getTime() - new Date(iso).getTime()) / 1000))
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h`
  const days = Math.floor(hours / 24)
  if (days < 14) return `${days}d`
  if (days < 365) return `${Math.floor(days / 7)}w`
  return `${Math.floor(days / 365)}y`
}

/** "2026-12-28 10:15 UTC" */
export function formatTimestamp(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return `${date.toISOString().slice(0, 16).replace('T', ' ')} UTC`
}

export function formatPValue(p: number | null): string {
  if (p === null) return 'n/a'
  if (p < 0.001) return '<0.001'
  return p.toFixed(3)
}

/** The random suffix of a run id: "r_20261228_101544_fcf2e6" becomes "fcf2e6". */
export function shortRunId(id: string): string {
  const suffix = id.split('_').pop()
  return suffix && suffix.length > 0 ? suffix : id
}

export function shortHash(hash: string): string {
  return hash.slice(0, 7)
}

export function formatMetricValue(value: number, unit: MetricUnit): string {
  switch (unit) {
    case 'ratio':
      return formatPercent(value)
    case 'count':
      return formatCount(value)
    case 'ms':
      return formatDuration(value)
    case 'usd':
      return formatCost(value)
  }
}

export function formatMetricDelta(delta: number, unit: MetricUnit): string {
  switch (unit) {
    case 'ratio':
      return `${formatSignedPoints(delta)} pts`
    case 'count':
      return signed(delta, 0)
    case 'ms':
      return `${delta < 0 ? MINUS : delta > 0 ? '+' : ''}${formatDuration(Math.abs(delta))}`
    case 'usd':
      return `${delta < 0 ? MINUS : delta > 0 ? '+' : ''}$${Math.abs(delta).toFixed(4)}`
  }
}

export function formatMetricInterval(ci: Interval | null, unit: MetricUnit): string {
  if (ci === null) return 'n/a'
  if (unit === 'ratio') return `${formatSignedPoints(ci[0])} to ${formatSignedPoints(ci[1])}`
  return `${formatMetricDelta(ci[0], unit)} to ${formatMetricDelta(ci[1], unit)}`
}

export function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${formatCount(count)} ${count === 1 ? singular : pluralForm}`
}
