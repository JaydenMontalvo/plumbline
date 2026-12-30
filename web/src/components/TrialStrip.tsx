import type { Trial } from '../types'
import styles from './TrialStrip.module.css'

type TrialOutcome = 'pass' | 'fail' | 'error'

export function trialOutcome(trial: Trial): TrialOutcome {
  if (trial.error !== null) return 'error'
  return trial.passed ? 'pass' : 'fail'
}

function summarize(trials: Trial[]): string {
  const outcomes = trials.map(trialOutcome)
  const count = (kind: TrialOutcome) => outcomes.filter((o) => o === kind).length
  const errors = count('error')
  return `${count('pass')} passed, ${count('fail')} failed${errors ? `, ${errors} errored` : ''}: ${outcomes.join(', ')}`
}

/**
 * One trial. Shapes differ as well as hues, so the strip reads in greyscale:
 * solid square for pass, crossed box for fail, dashed box for a harness error.
 */
function TrialMark({ outcome, size }: { outcome: TrialOutcome; size: number }) {
  const inset = size - 0.5
  return (
    <svg className={styles.mark} width={size} height={size} aria-hidden="true" focusable="false">
      {outcome === 'pass' && <rect className={styles.pass} width={size} height={size} rx="1" />}
      {outcome === 'fail' && (
        <>
          <rect className={styles.failBox} x="0.5" y="0.5" width={size - 1} height={size - 1} rx="1" />
          <path className={styles.failCross} d={`M0.5 0.5L${inset} ${inset}M${inset} 0.5L0.5 ${inset}`} />
        </>
      )}
      {outcome === 'error' && (
        <>
          <rect className={styles.errorBox} x="0.5" y="0.5" width={size - 1} height={size - 1} rx="1" />
          <circle className={styles.errorDot} cx={size / 2} cy={size / 2} r="1.25" />
        </>
      )}
    </svg>
  )
}

/** Per-trial outcomes of one case, in trial order. Makes flaky cases visible at a glance. */
export function TrialStrip({ trials }: { trials: Trial[] }) {
  return (
    <span className={styles.strip} role="img" aria-label={summarize(trials)}>
      {trials.map((trial, index) => (
        <TrialMark key={index} outcome={trialOutcome(trial)} size={10} />
      ))}
    </span>
  )
}

/** Stands in for a strip while the run that holds the trials is loading. */
export function TrialStripPlaceholder({ trials }: { trials: number }) {
  return <span className={styles.placeholder} style={{ width: trials * 13 - 3 }} aria-hidden="true" />
}

interface TrialPickerProps {
  trials: Trial[]
  selected: number
  onSelect: (index: number) => void
  label: string
}

export function TrialPicker({ trials, selected, onSelect, label }: TrialPickerProps) {
  return (
    <span className={styles.picker} role="group" aria-label={label}>
      {trials.map((trial, index) => (
        <button
          key={index}
          type="button"
          className={styles.pick}
          aria-pressed={index === selected}
          aria-label={`Trial ${index + 1}, ${trialOutcome(trial)}`}
          title={`Trial ${index + 1}: ${trialOutcome(trial)}`}
          onClick={() => onSelect(index)}
        >
          <TrialMark outcome={trialOutcome(trial)} size={12} />
        </button>
      ))}
    </span>
  )
}
