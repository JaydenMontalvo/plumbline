import type { Comparison, Verdict } from '../types'

export const VERDICT_LABEL: Record<Verdict, string> = {
  regressed: 'Regressed',
  improved: 'Improved',
  no_change: 'No change',
  inconclusive: 'Inconclusive',
}

// The sentence is the same string the CLI prints, so a run reads the same in
// the terminal, in a pull request comment and here. That is why it uses plain
// ASCII signs and always gives the signed interval of candidate minus baseline.

function points(ratio: number): string {
  return Math.abs(ratio * 100).toFixed(1)
}

/** Signed percentage points. A value that rounds to zero prints as "+0.0". */
function signedPoints(ratio: number): string {
  const text = points(ratio)
  return ratio < 0 && Number(text) !== 0 ? `-${text}` : `+${text}`
}

function pValue(p: number): string {
  return p < 0.001 ? 'p < 0.001' : `p = ${p.toFixed(3)}`
}

/** The part of the verdict sentence after the label, with its closing full stop. */
export function verdictDetail(comparison: Comparison): string {
  const { verdict, delta, ci, margin } = comparison
  const interval = `${signedPoints(ci[0])} to ${signedPoints(ci[1])}`

  switch (verdict) {
    case 'regressed':
      return `pass rate fell ${points(delta)} points (95% CI ${interval}), ${pValue(comparison.p_value)}.`
    case 'improved':
      return `pass rate rose ${points(delta)} points (95% CI ${interval}), ${pValue(comparison.p_value)}.`
    case 'no_change':
      return `the difference is within ±${points(margin)} points (95% CI ${interval}).`
    case 'inconclusive': {
      const wide = `the difference is ${signedPoints(delta)} points but the 95% CI ${interval} is too wide to rule a ±${points(margin)}-point change in or out.`
      if (comparison.needed_cases === null) return wide
      return `${wide} Detecting a change of that size would take about ${comparison.needed_cases} paired cases.`
    }
  }
}

export function verdictSentence(comparison: Comparison): string {
  if (!comparison.comparable) return 'Not comparable: the two runs share no cases.'
  return `${VERDICT_LABEL[comparison.verdict]}: ${verdictDetail(comparison)}`
}

/** Says how many baseline cases found a partner, or null when all of them did. */
export function coverageNote(comparison: Comparison): string | null {
  if (comparison.coverage >= 1) return null
  return `${comparison.n_paired} of ${comparison.baseline.summary.n_cases} baseline cases paired`
}
