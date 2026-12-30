import type { RunCase, RunHeader, Trial } from '../types'

/** Orders two runs for comparison: the older one is the baseline. */
export function comparePair(a: RunHeader, b: RunHeader): { baseline: RunHeader; candidate: RunHeader } {
  return a.created_at <= b.created_at ? { baseline: a, candidate: b } : { baseline: b, candidate: a }
}

export function hasErrors(runCase: RunCase): boolean {
  return runCase.trials.some((trial) => trial.error !== null)
}

export function isFailing(runCase: RunCase): boolean {
  return runCase.pass_rate < 1
}

function gradedTrials(runCase: RunCase): Trial[] {
  return runCase.trials.filter((trial) => trial.error === null)
}

export function gradedTrialCount(runCase: RunCase): number {
  return gradedTrials(runCase).length
}

/** Mean of a per-trial number over non-errored trials, or null when every trial errored. */
export function meanOverGraded(runCase: RunCase, pick: (trial: Trial) => number): number | null {
  const trials = gradedTrials(runCase)
  if (trials.length === 0) return null
  return trials.reduce((sum, trial) => sum + pick(trial), 0) / trials.length
}

export function uniqueTags(cases: { tags: string[] }[]): string[] {
  return [...new Set(cases.flatMap((c) => c.tags))].sort()
}

/**
 * The flagged cases before and after `currentId` in display order. The
 * current case does not need to be flagged itself.
 */
export function flaggedNeighbours(
  orderedIds: string[],
  flagged: ReadonlySet<string>,
  currentId: string,
): { previous: string | null; next: string | null } {
  const position = orderedIds.indexOf(currentId)
  if (position === -1) return { previous: null, next: null }
  const previous = orderedIds.slice(0, position).reverse().find((id) => flagged.has(id)) ?? null
  const next = orderedIds.slice(position + 1).find((id) => flagged.has(id)) ?? null
  return { previous, next }
}
