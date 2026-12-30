// Types for the data contract in docs/run-format.md and docs/api.md.
// Field names and nullability follow those documents exactly.

export type Interval = [number, number]

export interface GitInfo {
  commit: string
  branch: string
  dirty: boolean
}

export type Provider = 'claude-code' | 'openai-compatible' | 'mock'

export interface Variant {
  name: string
  provider: Provider
  model: string
  prompt_hash: string
  params: Record<string, unknown>
}

export interface Judge {
  provider: string
  model: string
  rubric_hash: string
}

export type GradeType = 'exact' | 'contains' | 'regex' | 'json' | 'rubric'

export interface Grade {
  /** Display name. Same as `type` unless the suite named the check. */
  grader: string
  type: GradeType
  passed: boolean
  score: number
  reason: string
}

export interface Trial {
  output: string
  passed: boolean
  score: number
  grades: Grade[]
  latency_ms: number
  tokens_in: number | null
  tokens_out: number | null
  cost_usd: number | null
  error: string | null
}

export interface RunCase {
  id: string
  vars: Record<string, unknown>
  expected: string | null
  tags: string[]
  trials: Trial[]
  passes: number
  pass_rate: number
  flaky: boolean
}

export interface RunSummary {
  n_cases: number
  pass_rate: number
  ci: Interval
  reliability: number
  flaky_cases: number
  errors: number
  mean_latency_ms: number
  cost_usd: number | null
}

/** A run without its cases, as returned by GET /api/runs. */
export interface RunHeader {
  schema: number
  id: string
  suite: string
  created_at: string
  git: GitInfo | null
  variant: Variant
  judge: Judge | null
  dataset_hash: string
  trials: number
  summary: RunSummary
}

export interface Run extends RunHeader {
  cases: RunCase[]
}

export type Verdict = 'regressed' | 'improved' | 'no_change' | 'inconclusive'

export type CaseStatus = 'regressed' | 'improved' | 'unchanged'

export interface CaseSide {
  passes: number
  trials: number
  pass_rate: number
  flaky: boolean
}

export interface ComparedCase {
  id: string
  tags: string[]
  baseline: CaseSide
  candidate: CaseSide
  delta: number
  status: CaseStatus
  p_value: number | null
}

export type MetricName = 'pass_rate' | 'reliability' | 'flaky_cases' | 'mean_latency_ms' | 'cost_usd'

export type MetricUnit = 'ratio' | 'count' | 'ms' | 'usd'

export interface Metric {
  name: MetricName
  label: string
  baseline: number
  candidate: number
  delta: number
  ci: Interval | null
  unit: MetricUnit
  higher_is_better: boolean
}

export interface Comparison {
  baseline: RunHeader
  candidate: RunHeader
  comparable: boolean
  warnings: string[]
  verdict: Verdict
  delta: number
  ci: Interval
  p_value: number
  margin: number
  n_paired: number
  /** n_paired divided by the baseline's scored cases. */
  coverage: number
  counts: Record<CaseStatus, number>
  needed_cases: number | null
  metrics: Metric[]
  cases: ComparedCase[]
  only_in_baseline: string[]
  only_in_candidate: string[]
}

export interface Disagreement {
  case_id: string
  trial: number
  output: string
  judge_passed: boolean
  human_passed: boolean
  judge_reason: string
}

export interface Calibration {
  created_at: string
  run_id: string
  judge: Judge
  n: number
  n_judged: number
  confusion: { tp: number; fp: number; fn: number; tn: number }
  agreement: number
  kappa: number
  kappa_ci: Interval | null
  sensitivity: number
  specificity: number
  sensitivity_ci: Interval
  specificity_ci: Interval
  false_pass_rate: number
  false_fail_rate: number
  /** Judge pass rate on the labelled outputs only. */
  sample_pass_rate: number
  /** Judge pass rate over all n_judged outputs. This is the number being corrected. */
  observed_pass_rate: number
  corrected_pass_rate: number | null
  corrected_ci: Interval | null
  disagreements: Disagreement[]
}
