import { describe, expect, it } from 'vitest'
import type { Comparison, RunHeader } from '../types'
import { comparisonMarkdown } from './markdown'
import { coverageNote, verdictSentence } from './verdict'

function header(id: string, variant: string, dirty: boolean): RunHeader {
  return {
    schema: 1,
    id,
    suite: 'support-triage',
    created_at: '2026-12-28T10:15:44Z',
    git: { commit: '4e1c9aa0b7d2f3a1', branch: 'main', dirty },
    variant: { name: variant, provider: 'claude-code', model: 'claude-haiku-4-5', prompt_hash: 'abc', params: {} },
    judge: null,
    dataset_hash: '9b1f0c2d3e4a',
    trials: 5,
    summary: {
      n_cases: 40,
      pass_rate: 0.9,
      ci: [0.8, 0.95],
      reliability: 0.8,
      flaky_cases: 3,
      errors: 0,
      mean_latency_ms: 900,
      cost_usd: 0.04,
    },
  }
}

function comparison(overrides: Partial<Comparison> = {}): Comparison {
  return {
    baseline: header('r_20261226_091412_021ace', 'prompt-v1', false),
    candidate: header('r_20261228_101544_fcf2e6', 'prompt-v2', true),
    comparable: true,
    warnings: [],
    verdict: 'regressed',
    delta: -0.065,
    ci: [-0.11, -0.021],
    p_value: 0.004,
    margin: 0.02,
    n_paired: 200,
    coverage: 1,
    counts: { regressed: 14, improved: 9, unchanged: 177 },
    needed_cases: null,
    metrics: [
      {
        name: 'pass_rate',
        label: 'Pass rate',
        baseline: 0.895,
        candidate: 0.83,
        delta: -0.065,
        ci: [-0.11, -0.021],
        unit: 'ratio',
        higher_is_better: true,
      },
      {
        name: 'mean_latency_ms',
        label: 'Mean latency',
        baseline: 900,
        candidate: 1020,
        delta: 120,
        ci: null,
        unit: 'ms',
        higher_is_better: false,
      },
    ],
    cases: [
      {
        id: 'multilingual-es-refund',
        tags: ['multilingual'],
        baseline: { passes: 5, trials: 5, pass_rate: 1, flaky: false },
        candidate: { passes: 0, trials: 5, pass_rate: 0, flaky: false },
        delta: -1,
        status: 'regressed',
        p_value: 0.0079,
      },
      {
        id: 'refund-late-delivery',
        tags: ['refund'],
        baseline: { passes: 5, trials: 5, pass_rate: 1, flaky: false },
        candidate: { passes: 5, trials: 5, pass_rate: 1, flaky: false },
        delta: 0,
        status: 'unchanged',
        p_value: 1,
      },
    ],
    only_in_baseline: [],
    only_in_candidate: [],
    ...overrides,
  }
}

describe('verdictSentence', () => {
  it('states a regression with the signed interval of the delta', () => {
    expect(verdictSentence(comparison({ delta: -0.19167, ci: [-0.30833, -0.08313], p_value: 0.0047 }))).toBe(
      'Regressed: pass rate fell 19.2 points (95% CI -30.8 to -8.3), p = 0.005.',
    )
  })

  it('states an improvement with plus signs', () => {
    expect(verdictSentence(comparison({ verdict: 'improved', delta: 0.12, ci: [0.041, 0.203], p_value: 0.004 }))).toBe(
      'Improved: pass rate rose 12.0 points (95% CI +4.1 to +20.3), p = 0.004.',
    )
  })

  it('prints very small p-values as a bound', () => {
    expect(verdictSentence(comparison({ p_value: 0.0002 }))).toContain(', p < 0.001.')
  })

  it('states equivalence against the margin', () => {
    expect(verdictSentence(comparison({ verdict: 'no_change', delta: 0.005, ci: [-0.01, 0.015] }))).toBe(
      'No change: the difference is within ±2.0 points (95% CI -1.0 to +1.5).',
    )
  })

  it('says how many cases an inconclusive result would need', () => {
    expect(
      verdictSentence(comparison({ verdict: 'inconclusive', delta: -0.025, ci: [-0.117, 0.067], needed_cases: 1299 })),
    ).toBe(
      'Inconclusive: the difference is -2.5 points but the 95% CI -11.7 to +6.7 is too wide to rule a ±2.0-point change in or out. Detecting a change of that size would take about 1299 paired cases.',
    )
  })

  it('omits the case estimate when the API gives none', () => {
    expect(
      verdictSentence(comparison({ verdict: 'inconclusive', delta: 0.02, ci: [-0.035, 0.08], needed_cases: null })),
    ).toBe(
      'Inconclusive: the difference is +2.0 points but the 95% CI -3.5 to +8.0 is too wide to rule a ±2.0-point change in or out.',
    )
  })

  it('never prints a negative zero', () => {
    const sentence = verdictSentence(comparison({ verdict: 'no_change', delta: 0, ci: [-0.0004, 0.0004] }))
    expect(sentence).toContain('(95% CI +0.0 to +0.0)')
  })

  it('handles runs that share no cases', () => {
    expect(
      verdictSentence(
        comparison({ comparable: false, verdict: 'inconclusive', delta: 0, ci: [0, 0], p_value: 1, metrics: [], cases: [] }),
      ),
    ).toBe('Not comparable: the two runs share no cases.')
  })
})

describe('coverageNote', () => {
  it('is silent when every baseline case is paired', () => {
    expect(coverageNote(comparison())).toBeNull()
  })

  it('counts paired cases against the baseline when some are missing', () => {
    expect(coverageNote(comparison({ n_paired: 22, coverage: 0.55 }))).toBe('22 of 40 baseline cases paired')
  })
})

describe('comparisonMarkdown', () => {
  it('produces a compact pull request summary', () => {
    expect(comparisonMarkdown(comparison({ warnings: ['The runs used different dataset hashes.'] }))).toBe(
      [
        '**plumbline, support-triage.** Regressed: pass rate fell 6.5 points (95% CI -11.0 to -2.1), p = 0.004.',
        '',
        '- Baseline: `021ace` prompt-v1 on claude-haiku-4-5, commit `4e1c9aa`',
        '- Candidate: `fcf2e6` prompt-v2 on claude-haiku-4-5, commit `4e1c9aa` (dirty)',
        '- 200 paired cases: 14 regressed, 9 improved, 177 unchanged',
        '- Warning: The runs used different dataset hashes.',
        '',
        '| Metric | Baseline | Candidate | Delta | 95% CI |',
        '| --- | --- | --- | --- | --- |',
        '| Pass rate | 89.5% | 83.0% | -6.5 pts | -11.0 to -2.1 |',
        '| Mean latency | 900 ms | 1.02 s | +120 ms | n/a |',
        '',
        '| Regressed case | Baseline | Candidate | p |',
        '| --- | --- | --- | --- |',
        '| `multilingual-es-refund` | 5/5 | 0/5 | 0.008 |',
        '',
      ].join('\n'),
    )
  })

  it('opens with the same sentence the CLI prints', () => {
    const c = comparison({ verdict: 'no_change', delta: 0.005, ci: [-0.01, 0.015] })
    expect(comparisonMarkdown(c)).toContain(`**plumbline, support-triage.** ${verdictSentence(c)}\n`)
  })

  it('uses plain minus signs in the tables', () => {
    expect(comparisonMarkdown(comparison())).not.toContain('\u2212')
  })

  it('leaves out the regressed table when nothing regressed', () => {
    const text = comparisonMarkdown(comparison({ cases: [], counts: { regressed: 0, improved: 0, unchanged: 0 } }))
    expect(text).not.toContain('Regressed case')
  })

  it('caps the number of listed cases', () => {
    const one = comparison().cases[0]!
    const cases = Array.from({ length: 13 }, (_, i) => ({ ...one, id: `case-${i}` }))
    const text = comparisonMarkdown(comparison({ cases }))
    expect(text).toContain('`case-9`')
    expect(text).not.toContain('`case-10`')
    expect(text).toContain('and 3 more regressed cases.')
  })
})
