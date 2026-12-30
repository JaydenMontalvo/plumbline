// Generates the synthetic fixtures in web/fixtures from a fixed seed.
// Every aggregate is derived from the per-trial data, so the files follow
// docs/run-format.md and docs/api.md and stay internally consistent.
//
//   node scripts/generate-fixtures.mjs

import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { CASES } from './cases.mjs'

const OUT_DIR = fileURLToPath(new URL('../fixtures/', import.meta.url))
const TRIALS = 5
const MARGIN = 0.03
const RESAMPLES = 4000

function mulberry32(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const hex = (rng, length) =>
  Array.from({ length }, () => Math.floor(rng() * 16).toString(16)).join('')
const pick = (rng, items) => items[Math.floor(rng() * items.length)]
const round = (value, digits = 4) => Number(value.toFixed(digits))
const mean = (values) => values.reduce((sum, v) => sum + v, 0) / values.length

function shuffle(rng, items) {
  const out = [...items]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

function quantile(sorted, q) {
  const pos = (sorted.length - 1) * q
  const lo = Math.floor(pos)
  const hi = Math.ceil(pos)
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo)
}

function bootstrapCi(rng, n, statistic) {
  const stats = []
  for (let b = 0; b < RESAMPLES; b++) {
    const sample = Array.from({ length: n }, () => Math.floor(rng() * n))
    const value = statistic(sample)
    if (Number.isFinite(value)) stats.push(value)
  }
  stats.sort((a, b) => a - b)
  return [round(quantile(stats, 0.025)), round(quantile(stats, 0.975))]
}

function wilson(successes, n) {
  const z = 1.959964
  const p = successes / n
  const denom = 1 + (z * z) / n
  const centre = (p + (z * z) / (2 * n)) / denom
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / denom
  return [round(Math.max(0, centre - half)), round(Math.min(1, centre + half))]
}

const logFactorial = (() => {
  const table = [0]
  return (n) => {
    for (let i = table.length; i <= n; i++) table.push(table[i - 1] + Math.log(i))
    return table[n]
  }
})()

/** Two-sided Fisher exact test for the table [[a, b], [c, d]]. */
function fisherExact(a, b, c, d) {
  const row1 = a + b
  const row2 = c + d
  const col1 = a + c
  const n = row1 + row2
  const logP = (x) =>
    logFactorial(row1) + logFactorial(row2) + logFactorial(col1) + logFactorial(n - col1) -
    logFactorial(n) - logFactorial(x) - logFactorial(row1 - x) -
    logFactorial(col1 - x) - logFactorial(row2 - col1 + x)
  const observed = logP(a)
  let p = 0
  for (let x = Math.max(0, col1 - row2); x <= Math.min(row1, col1); x++) {
    if (logP(x) <= observed + 1e-9) p += Math.exp(logP(x))
  }
  return Math.min(1, p)
}

function signFlipPValue(rng, diffs) {
  const observed = Math.abs(mean(diffs))
  const rounds = 20000
  let extreme = 0
  for (let r = 0; r < rounds; r++) {
    let sum = 0
    for (const d of diffs) sum += rng() < 0.5 ? d : -d
    if (Math.abs(sum / diffs.length) >= observed - 1e-12) extreme++
  }
  return (extreme + 1) / (rounds + 1)
}

// ---------------------------------------------------------------------------
// Runs

const OPENERS = ['Thanks for getting in touch. ', 'Thank you for reaching out. ', 'Thanks for your message. ']
const CLOSERS = [' Let me know if there is anything else I can help with.', ' Please reply here if you need anything more.', '']

const idRng = mulberry32(8347)
const COMMIT_V1 = hex(idRng, 40)
const COMMIT_V2_WIP = hex(idRng, 40)
const COMMIT_V2 = hex(idRng, 40)
const PROMPT_V1 = hex(idRng, 12)
const PROMPT_V2 = hex(idRng, 12)
const DATASET_HASH = hex(idRng, 12)
const RUBRIC_HASH = hex(idRng, 12)

const JUDGE = { provider: 'claude-code', model: 'claude-sonnet-5-6', rubric_hash: RUBRIC_HASH }

const HAIKU = { model: 'claude-haiku-4-5', latency: 870, inPrice: 1, outPrice: 5 }
const SONNET = { model: 'claude-sonnet-5-6', latency: 2140, inPrice: 3, outPrice: 15 }

// column: index into each case's `passes`
// errors: [case id, trial index, message, 'judge' when the judge failed after the model answered]
const RUN_SPECS = [
  {
    column: 0,
    stamp: ['20261226', '091412'],
    variant: 'prompt-v1',
    prompt: PROMPT_V1,
    model: HAIKU,
    git: { commit: COMMIT_V1, branch: 'main', dirty: false },
    errors: [],
  },
  {
    column: 2,
    stamp: ['20261227', '160358'],
    variant: 'prompt-v1',
    prompt: PROMPT_V1,
    model: SONNET,
    git: { commit: COMMIT_V1, branch: 'main', dirty: false },
    errors: [
      ['shipping-wrong-item', 4, 'provider timeout: no response from claude after 120000 ms'],
      ['technical-export-timeout', 1, 'claude exited with code 1: rate limit reached, retry after 41 s'],
    ],
  },
  {
    column: 1,
    stamp: ['20261228', '101544'],
    variant: 'prompt-v2',
    prompt: PROMPT_V2,
    model: HAIKU,
    git: { commit: COMMIT_V2_WIP, branch: 'concise-prompt', dirty: true },
    errors: [
      ['privacy-data-export', 2, 'provider timeout: no response from claude after 120000 ms'],
      ['billing-seat-count', 1, 'judge failed: claude exited with code 1: rate limit reached, retry after 38 s', 'judge'],
    ],
  },
  {
    column: 3,
    stamp: ['20261228', '154207'],
    variant: 'prompt-v2',
    prompt: PROMPT_V2,
    model: SONNET,
    git: { commit: COMMIT_V2, branch: 'concise-prompt', dirty: false },
    errors: [],
  },
]

function renderOutput(category, priority, reply) {
  return `category: ${category}\npriority: ${priority}\nreply: ${reply}`
}

function buildTrial(rng, spec, testCase, passed) {
  const concise = spec.variant === 'prompt-v2'
  const dress = (reply) =>
    testCase.plain || concise ? reply : pick(rng, OPENERS) + reply + pick(rng, CLOSERS)

  const bad = testCase.bad
  const categoryOk = passed || bad.grader !== 'category-match'
  const replyOk = passed || bad.grader !== 'reply-policy'
  const category = categoryOk ? testCase.category : bad.category
  const priority = categoryOk ? testCase.priority : bad.priority
  const reply = dress(passed ? testCase.good : bad.reply)
  const output = renderOutput(category, priority, reply)

  const judgeScore = replyOk ? (rng() < 0.8 ? 1 : 0.75) : rng() < 0.7 ? 0 : 0.25
  const grades = [
    {
      grader: 'category-match',
      type: 'regex',
      passed: categoryOk,
      score: categoryOk ? 1 : 0,
      reason: categoryOk
        ? `category ${category} and priority ${priority} match the reference`
        : `expected ${testCase.category} / ${testCase.priority}, got ${category} / ${priority}`,
    },
    {
      grader: 'reply-policy',
      type: 'rubric',
      passed: replyOk,
      score: judgeScore,
      reason: replyOk
        ? (bad.grader === 'category-match' && !passed
            ? 'The reply itself is accurate and follows policy. Routing is graded separately.'
            : testCase.ok)
        : bad.reason,
    },
  ]

  const tokensIn = 412 + Math.round(testCase.message.length / 3.6)
  const tokensOut = Math.round(output.length / 3.8)
  const jitter = Math.exp((rng() + rng() + rng() - 1.5) * 0.45)
  return {
    output,
    passed,
    score: round(mean(grades.map((g) => g.score)), 4),
    grades,
    latency_ms: Math.round(spec.model.latency * jitter + tokensOut * 4),
    tokens_in: tokensIn,
    tokens_out: tokensOut,
    cost_usd: round((tokensIn * spec.model.inPrice + tokensOut * spec.model.outPrice) / 1e6, 6),
    error: null,
  }
}

function erroredTrial(message) {
  return {
    output: '',
    passed: false,
    score: 0,
    grades: [],
    latency_ms: 0,
    tokens_in: null,
    tokens_out: null,
    cost_usd: null,
    error: message,
  }
}

/** The model answered and the code-graded checks ran, then the judge call failed. */
function judgeFailedTrial(trial, message) {
  return {
    ...trial,
    passed: false,
    score: 0,
    grades: trial.grades.filter((g) => g.type !== 'rubric'),
    error: message,
  }
}

const passedEveryTrial = (side) => side.trials > 0 && side.passes === side.trials

function buildRun(spec, index) {
  const rng = mulberry32(1000 + index)
  const cases = CASES.map((testCase) => {
    const passCount = testCase.passes[spec.column]
    const outcomes = shuffle(rng, Array.from({ length: TRIALS }, (_, i) => i < passCount))
    const trials = outcomes.map((passed) => buildTrial(rng, spec, testCase, passed))
    for (const [caseId, trialIndex, message, kind] of spec.errors) {
      if (caseId !== testCase.id) continue
      trials[trialIndex] = kind === 'judge' ? judgeFailedTrial(trials[trialIndex], message) : erroredTrial(message)
    }
    const graded = trials.filter((t) => t.error === null)
    const passes = graded.filter((t) => t.passed).length
    return {
      id: testCase.id,
      vars: { message: testCase.message, plan: testCase.plan },
      expected: `${testCase.category} / ${testCase.priority}`,
      tags: testCase.tags,
      trials,
      passes,
      pass_rate: graded.length ? round(passes / graded.length) : 0,
      flaky: passes > 0 && passes < graded.length,
    }
  })

  const scored = cases.filter((c) => c.trials.some((t) => t.error === null))
  const rates = scored.map((c) => c.pass_rate)
  const allTrials = cases.flatMap((c) => c.trials)
  const graded = allTrials.filter((t) => t.error === null)

  return {
    schema: 1,
    id: `r_${spec.stamp[0]}_${spec.stamp[1]}_${hex(rng, 6)}`,
    suite: 'support-triage',
    created_at: `${spec.stamp[0].replace(/(\d{4})(\d{2})(\d{2})/, '$1-$2-$3')}T${spec.stamp[1].replace(/(\d{2})(\d{2})(\d{2})/, '$1:$2:$3')}Z`,
    git: spec.git,
    variant: {
      name: spec.variant,
      provider: 'claude-code',
      model: spec.model.model,
      prompt_hash: spec.prompt,
      params: { max_turns: 1 },
    },
    judge: JUDGE,
    dataset_hash: DATASET_HASH,
    trials: TRIALS,
    cases,
    summary: {
      n_cases: scored.length,
      pass_rate: round(mean(rates)),
      ci: bootstrapCi(rng, rates.length, (sample) => mean(sample.map((i) => rates[i]))),
      reliability: round(mean(scored.map((c) => (c.pass_rate === 1 ? 1 : 0)))),
      flaky_cases: cases.filter((c) => c.flaky).length,
      errors: allTrials.length - graded.length,
      mean_latency_ms: round(mean(graded.map((t) => t.latency_ms)), 1),
      cost_usd: round(graded.reduce((sum, t) => sum + t.cost_usd, 0), 4),
    },
  }
}

const header = ({ cases: _cases, ...rest }) => rest

// ---------------------------------------------------------------------------
// Comparisons

function caseSide(runCase) {
  const trials = runCase.trials.filter((t) => t.error === null).length
  return { passes: runCase.passes, trials, pass_rate: runCase.pass_rate, flaky: runCase.flaky }
}

function buildComparison(baseline, candidate, seed) {
  const rng = mulberry32(seed)
  const candidateById = new Map(candidate.cases.map((c) => [c.id, c]))
  const baselineIds = new Set(baseline.cases.map((c) => c.id))

  const cases = baseline.cases
    .filter((c) => candidateById.has(c.id))
    .map((b) => {
      const left = caseSide(b)
      const right = caseSide(candidateById.get(b.id))
      const pValue = fisherExact(left.passes, left.trials - left.passes, right.passes, right.trials - right.passes)
      const delta = round(right.pass_rate - left.pass_rate)
      // A case counts as changed when at least half of its trials changed outcome.
      const changed = Math.abs(delta) >= 0.5
      return {
        id: b.id,
        tags: b.tags,
        baseline: left,
        candidate: right,
        delta,
        status: changed ? (delta < 0 ? 'regressed' : 'improved') : 'unchanged',
        p_value: round(pValue),
      }
    })
    .sort((a, b) => a.delta - b.delta || a.id.localeCompare(b.id))

  const diffs = cases.map((c) => c.delta)
  const delta = round(mean(diffs))
  const pValue = round(signFlipPValue(rng, diffs))
  const baselineScored = baseline.cases.filter((c) => c.trials.some((t) => t.error === null)).length
  const coverage = round(cases.length / baselineScored)

  // Identical differences leave the bootstrap nothing to resample, so bound
  // the share of cases that could differ instead of reporting zero width.
  let ci
  if (diffs.every((d) => d === diffs[0])) {
    const bound = wilson(0, diffs.length)[1]
    ci = [round(Math.max(-1, delta - bound)), round(Math.min(1, delta + bound))]
  } else {
    ci = bootstrapCi(rng, diffs.length, (sample) => mean(sample.map((i) => diffs[i])))
  }

  let verdict = 'inconclusive'
  if (cases.length >= 10 && coverage >= 0.9) {
    const excludesZero = ci[1] < 0 || ci[0] > 0
    if (excludesZero && pValue < 0.05) verdict = delta < 0 ? 'regressed' : 'improved'
    else if (ci[0] >= -MARGIN && ci[1] <= MARGIN) verdict = 'no_change'
  }

  const variance = mean(diffs.map((d) => (d - delta) ** 2)) * (diffs.length / (diffs.length - 1))
  const neededCases = Math.ceil(((1.959964 + 0.841621) ** 2 * variance) / MARGIN ** 2)

  const warnings = []
  if (baseline.dataset_hash !== candidate.dataset_hash) warnings.push('The runs used different dataset hashes.')
  if (baseline.judge?.rubric_hash !== candidate.judge?.rubric_hash) warnings.push('The runs were graded by different judges.')
  const unevenTrials = cases.filter((c) => c.baseline.trials !== c.candidate.trials).length
  if (unevenTrials > 0) {
    warnings.push(
      `${unevenTrials} ${unevenTrials === 1 ? 'case has' : 'cases have'} a different number of graded trials on each side because of errored trials.`,
    )
  }

  const relBase = cases.map((c) => (passedEveryTrial(c.baseline) ? 1 : 0))
  const relCand = cases.map((c) => (passedEveryTrial(c.candidate) ? 1 : 0))
  const relDiffs = relBase.map((b, i) => relCand[i] - b)

  const metric = (name, label, unit, higherIsBetter, base, cand, metricCi = null) => ({
    name,
    label,
    baseline: base,
    candidate: cand,
    delta: round(cand - base, unit === 'usd' ? 4 : unit === 'ms' ? 1 : 4),
    ci: metricCi,
    unit,
    higher_is_better: higherIsBetter,
  })

  return {
    baseline: header(baseline),
    candidate: header(candidate),
    comparable: true,
    warnings,
    verdict,
    delta,
    ci,
    p_value: pValue,
    margin: MARGIN,
    n_paired: cases.length,
    coverage,
    counts: {
      regressed: cases.filter((c) => c.status === 'regressed').length,
      improved: cases.filter((c) => c.status === 'improved').length,
      unchanged: cases.filter((c) => c.status === 'unchanged').length,
    },
    needed_cases: verdict === 'inconclusive' ? neededCases : null,
    metrics: [
      metric('pass_rate', 'Pass rate', 'ratio', true, baseline.summary.pass_rate, candidate.summary.pass_rate, ci),
      metric(
        'reliability',
        'Reliability',
        'ratio',
        true,
        round(mean(relBase)),
        round(mean(relCand)),
        bootstrapCi(rng, relDiffs.length, (sample) => mean(sample.map((i) => relDiffs[i]))),
      ),
      metric('flaky_cases', 'Flaky cases', 'count', false, baseline.summary.flaky_cases, candidate.summary.flaky_cases),
      metric('mean_latency_ms', 'Mean latency', 'ms', false, baseline.summary.mean_latency_ms, candidate.summary.mean_latency_ms),
      metric('cost_usd', 'Cost', 'usd', false, baseline.summary.cost_usd, candidate.summary.cost_usd),
    ],
    cases,
    only_in_baseline: baseline.cases.filter((c) => !candidateById.has(c.id)).map((c) => c.id),
    only_in_candidate: candidate.cases.filter((c) => !baselineIds.has(c.id)).map((c) => c.id),
  }
}

// ---------------------------------------------------------------------------
// Calibration

function buildCalibration(run) {
  const rng = mulberry32(5150)
  const judgeGrade = ({ trial }) => trial.grades.find((g) => g.type === 'rubric')
  // Every output the judge graded, whether or not a person labelled it.
  const judged = run.cases.flatMap((c) =>
    c.trials.map((trial, index) => ({ caseId: c.id, index, trial })).filter((item) => judgeGrade(item)),
  )
  const judgePassed = (item) => judgeGrade(item).passed
  const passRate = (items) => items.filter(judgePassed).length / items.length

  const sample = [
    ...shuffle(rng, judged.filter(judgePassed)).slice(0, 36),
    ...shuffle(rng, judged.filter((item) => !judgePassed(item))).slice(0, 14),
  ]

  // A human reviewer overrules the judge on a handful of outputs.
  const overruled = new Set([
    ...shuffle(rng, sample.filter(judgePassed)).slice(0, 3),
    ...shuffle(rng, sample.filter((item) => !judgePassed(item))).slice(0, 2),
  ])
  const labels = sample.map((item) => {
    const judge = judgePassed(item)
    return { ...item, judge, human: overruled.has(item) ? !judge : judge }
  })

  const count = (rows, judge, human) => rows.filter((l) => l.judge === judge && l.human === human).length
  /** observed: the judge pass rate over all judged outputs, which is what gets corrected. */
  const measures = (rows, observed) => {
    const tp = count(rows, true, true)
    const fp = count(rows, true, false)
    const fn = count(rows, false, true)
    const tn = count(rows, false, false)
    const n = rows.length
    const agreement = (tp + tn) / n
    const chance = ((tp + fp) * (tp + fn) + (fn + tn) * (fp + tn)) / (n * n)
    const sensitivity = tp / (tp + fn)
    const specificity = tn / (tn + fp)
    const informative = sensitivity + specificity - 1
    return {
      tp, fp, fn, tn, n, agreement, sensitivity, specificity,
      kappa: (agreement - chance) / (1 - chance),
      corrected: informative > 0 ? Math.min(1, Math.max(0, (observed + specificity - 1) / informative)) : null,
    }
  }

  const observed = passRate(judged)
  const m = measures(labels, observed)

  // Resample cases, not outputs: several outputs of one case are one unit.
  const group = (items) => [...Map.groupBy(items, (item) => item.caseId).values()]
  const labelGroups = group(labels)
  const judgedGroups = group(judged)
  const draw = (groups) => groups.map(() => groups[Math.floor(rng() * groups.length)]).flat()
  const resample = (statistic) =>
    bootstrapCi(rng, 1, () => statistic(measures(draw(labelGroups), passRate(draw(judgedGroups)))) ?? NaN)

  return {
    created_at: '2026-12-29T11:26:40Z',
    run_id: run.id,
    judge: run.judge,
    n: m.n,
    n_judged: judged.length,
    confusion: { tp: m.tp, fp: m.fp, fn: m.fn, tn: m.tn },
    agreement: round(m.agreement),
    kappa: round(m.kappa),
    kappa_ci: resample((r) => r.kappa),
    sensitivity: round(m.sensitivity),
    specificity: round(m.specificity),
    sensitivity_ci: wilson(m.tp, m.tp + m.fn),
    specificity_ci: wilson(m.tn, m.tn + m.fp),
    false_pass_rate: round(1 - m.specificity),
    false_fail_rate: round(1 - m.sensitivity),
    sample_pass_rate: round(passRate(labels)),
    observed_pass_rate: round(observed),
    corrected_pass_rate: m.corrected === null ? null : round(m.corrected),
    corrected_ci: m.corrected === null ? null : resample((r) => r.corrected),
    disagreements: labels
      .filter((l) => l.judge !== l.human)
      .map((l) => ({
        case_id: l.caseId,
        trial: l.index,
        output: l.trial.output,
        judge_passed: l.judge,
        human_passed: l.human,
        judge_reason: judgeGrade(l).reason,
      })),
  }
}

// ---------------------------------------------------------------------------
// Write

function expectVerdict(comparisons, baseline, candidate, verdict) {
  const found = comparisons.get(`${baseline.id}__${candidate.id}`)
  if (found.verdict !== verdict) {
    throw new Error(
      `${baseline.variant.name}/${baseline.variant.model} vs ${candidate.variant.name}/${candidate.variant.model}: ` +
        `expected ${verdict}, got ${found.verdict} (delta ${found.delta}, ci ${found.ci})`,
    )
  }
}

const runs = RUN_SPECS.map(buildRun)
const [haikuV1, sonnetV1, haikuV2, sonnetV2] = runs

const comparisons = new Map()
runs.forEach((baseline, i) => {
  runs.forEach((candidate, j) => {
    if (i !== j) comparisons.set(`${baseline.id}__${candidate.id}`, buildComparison(baseline, candidate, 100 + i * 10 + j))
  })
})

expectVerdict(comparisons, haikuV1, haikuV2, 'regressed')
expectVerdict(comparisons, haikuV1, sonnetV1, 'inconclusive')
expectVerdict(comparisons, sonnetV1, sonnetV2, 'no_change')
expectVerdict(comparisons, haikuV2, sonnetV2, 'improved')

mkdirSync(OUT_DIR, { recursive: true })
for (const name of readdirSync(OUT_DIR)) {
  if (name.endsWith('.json')) rmSync(OUT_DIR + name)
}

const write = (name, data) => writeFileSync(OUT_DIR + name, JSON.stringify(data, null, 1) + '\n')

write('runs.json', runs.map(header).sort((a, b) => b.id.localeCompare(a.id)))
for (const run of runs) write(`run.${run.id}.json`, run)
for (const [key, comparison] of comparisons) write(`compare.${key}.json`, comparison)
write('calibration.json', buildCalibration(haikuV2))

for (const run of runs) {
  const s = run.summary
  console.log(
    `${run.id}  ${run.variant.name}  ${run.variant.model.padEnd(18)} pass ${(s.pass_rate * 100).toFixed(1)}%  ` +
      `ci ${s.ci.map((v) => (v * 100).toFixed(1)).join(' to ')}  flaky ${s.flaky_cases}  errors ${s.errors}`,
  )
}
for (const [key, c] of comparisons) {
  console.log(`${key}  ${c.verdict.padEnd(12)} delta ${(c.delta * 100).toFixed(1)}  ci ${c.ci.map((v) => (v * 100).toFixed(1)).join(' to ')}  p ${c.p_value}`)
}
