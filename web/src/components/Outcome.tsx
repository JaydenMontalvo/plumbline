import type { CaseStatus } from '../types'
import { Glyph, type GlyphKind } from './Glyph'
import styles from './Outcome.module.css'

export type OutcomeKind = 'pass' | 'fail' | 'flaky' | 'error'

/**
 * A pass, fail or harness error, as glyph plus word. Flaky (trials disagree)
 * is its own neutral outcome: it is a reliability problem, not a failure.
 */
export function Outcome({ kind, label = kind }: { kind: OutcomeKind; label?: string }) {
  return (
    <span className={`${styles.outcome} ${styles[kind]}`}>
      <Glyph kind={kind} />
      {label}
    </span>
  )
}

const STATUS_GLYPH: Record<CaseStatus, GlyphKind | null> = {
  regressed: 'down',
  improved: 'up',
  unchanged: null,
}

export function StatusLabel({ status }: { status: CaseStatus }) {
  const glyph = STATUS_GLYPH[status]
  return (
    <span className={`${styles.outcome} ${styles[status]}`}>
      {glyph && <Glyph kind={glyph} />}
      {status}
    </span>
  )
}

export type Direction = 'better' | 'worse' | 'neutral'

/**
 * A signed change. The sign says which way the number moved; the triangle
 * and hue say whether that is better or worse, and only appear when the
 * caller judges the change meaningful.
 */
export function Change({ text, direction }: { text: string; direction: Direction }) {
  if (direction === 'neutral') return <span className={styles.numeric}>{text}</span>
  const better = direction === 'better'
  return (
    <span className={`${styles.outcome} ${styles.numeric} ${better ? styles.improved : styles.regressed}`}>
      <Glyph kind={better ? 'up' : 'down'} />
      {text}
      <span className="sr-only">{better ? '(better)' : '(worse)'}</span>
    </span>
  )
}
