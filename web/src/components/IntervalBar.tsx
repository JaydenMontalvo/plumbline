import type { Interval } from '../types'
import styles from './IntervalBar.module.css'

interface IntervalBarProps {
  value: number
  ci: Interval | null
  /** Defaults to 0 to 1. A scale that crosses zero gets a tick at zero. */
  domain?: Interval
  width?: number
  label: string
}

const HEIGHT = 14
const MID = HEIGHT / 2

/**
 * An estimate (tick) and its interval (line) on a fixed scale, so bars in a
 * column can be compared by eye.
 */
export function IntervalBar({ value, ci, domain = [0, 1], width = 88, label }: IntervalBarProps) {
  const [min, max] = domain
  const x = (v: number) => 1 + ((Math.min(Math.max(v, min), max) - min) / (max - min)) * (width - 2)
  const crossesZero = min < 0 && max > 0

  return (
    <svg className={styles.bar} width={width} height={HEIGHT} role="img" aria-label={label}>
      <path
        className={styles.track}
        d={`M0.5 ${MID}H${width - 0.5}M0.5 ${MID - 3}v6M${crossesZero ? x(0) : width / 2} ${crossesZero ? `${MID - 5}v10` : `${MID - 2}v4`}M${width - 0.5} ${MID - 3}v6`}
        fill="none"
      />
      {ci && <path className={styles.interval} d={`M${x(ci[0])} ${MID}H${x(ci[1])}`} strokeWidth="4" />}
      <rect className={styles.estimate} x={x(value) - 1} y={1} width={2} height={HEIGHT - 2} />
    </svg>
  )
}
