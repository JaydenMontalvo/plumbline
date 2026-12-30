import { useState } from 'react'
import { type Resource, useComparison, useRun } from '../api/resources'
import { CommitRef } from '../components/CommitRef'
import { DeltaPlot } from '../components/DeltaPlot'
import { Glyph } from '../components/Glyph'
import { Change, type Direction, StatusLabel } from '../components/Outcome'
import { Bone, EmptyState, ErrorState, type SkeletonColumn, TableSkeleton } from '../components/States'
import { TagFilter } from '../components/TagFilter'
import { TrialStrip, TrialStripPlaceholder } from '../components/TrialStrip'
import { useHotkeys } from '../hooks/useHotkeys'
import { navigate } from '../hooks/useLocation'
import { useRowCursor } from '../hooks/useRowCursor'
import {
  formatMetricDelta,
  formatMetricInterval,
  formatMetricValue,
  formatPValue,
  formatSignedPoints,
  plural,
  shortRunId,
} from '../lib/format'
import { copyText } from '../lib/clipboard'
import { comparisonMarkdown } from '../lib/markdown'
import { uniqueTags } from '../lib/runs'
import {
  caseHref,
  compareHref,
  type CompareState,
  decodeCompareState,
  runHref,
  runsHref,
  type StatusFilter,
} from '../lib/urlState'
import { coverageNote, VERDICT_LABEL, verdictDetail, verdictSentence } from '../lib/verdict'
import type { CaseSide, CaseStatus, ComparedCase, Comparison, Metric, Run, RunHeader, Trial } from '../types'
import styles from './CompareScreen.module.css'

const CASE_COLUMNS: SkeletonColumn[] = [
  { label: 'Case', width: 180 },
  { label: 'Tags', width: 110 },
  { label: 'Baseline', width: 96 },
  { label: 'Candidate', width: 96 },
  { label: 'Delta, pts', width: 44, numeric: true },
  { label: 'Status', width: 70 },
  { label: 'p', width: 36, numeric: true },
]

const STATUSES: CaseStatus[] = ['regressed', 'improved', 'unchanged']

type TrialsById = Map<string, Trial[]> | null

function trialsById(run: Resource<Run>): TrialsById {
  return run.status === 'ready' ? new Map(run.data.cases.map((c) => [c.id, c.trials])) : null
}

function SideRow({ role, run, other }: { role: string; run: RunHeader; other: RunHeader }) {
  const tone = (same: boolean) => (same ? styles.same : undefined)
  return (
    <tr>
      <th scope="row">{role}</th>
      <td>
        <a className="cell-link" href={runHref(run.id)} title={run.id}>
          {shortRunId(run.id)}
        </a>
      </td>
      <td className={tone(run.variant.name === other.variant.name)}>{run.variant.name}</td>
      <td className={tone(run.variant.model === other.variant.model)}>
        <span className="mono">{run.variant.model}</span>
        <span className={`quiet ${styles.provider}`}> via {run.variant.provider}</span>
      </td>
      <td className={tone(run.git?.commit === other.git?.commit && run.git?.dirty === other.git?.dirty)}>
        <CommitRef git={run.git} />
      </td>
      <td className={`mono ${tone(run.dataset_hash === other.dataset_hash) ?? ''}`}>{run.dataset_hash}</td>
      <td className={`mono ${tone(run.trials === other.trials) ?? ''}`}>{run.trials}</td>
    </tr>
  )
}

function CopyMarkdownButton({ comparison }: { comparison: Comparison }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')

  async function copy() {
    setState((await copyText(comparisonMarkdown(comparison))) ? 'copied' : 'failed')
    window.setTimeout(() => setState('idle'), 1600)
  }

  return (
    <button type="button" className="btn" onClick={copy}>
      <span aria-live="polite">
        {state === 'idle' ? 'Copy as Markdown' : state === 'copied' ? 'Copied to clipboard' : 'Copy failed'}
      </span>
    </button>
  )
}

function ContextBar({ comparison, state }: { comparison: Comparison; state: CompareState }) {
  const { baseline, candidate } = comparison
  const coverage = coverageNote(comparison)
  return (
    <header className={styles.context}>
      <table className={styles.sides}>
        <thead>
          <tr>
            <th scope="col">
              <span className="sr-only">Side</span>
            </th>
            <th scope="col">Run</th>
            <th scope="col">Variant</th>
            <th scope="col">Model</th>
            <th scope="col">Commit</th>
            <th scope="col">Dataset</th>
            <th scope="col">Trials</th>
          </tr>
        </thead>
        <tbody>
          <SideRow role="Baseline" run={baseline} other={candidate} />
          <SideRow role="Candidate" run={candidate} other={baseline} />
        </tbody>
      </table>
      {coverage && <p className={styles.coverage}>{coverage}</p>}
      <div className={styles.actions}>
        <a
          className="btn"
          href={compareHref({ ...state, baseline: state.candidate, candidate: state.baseline, status: 'all' })}
        >
          Swap sides
        </a>
        <CopyMarkdownButton comparison={comparison} />
      </div>
    </header>
  )
}

function VerdictSentence({ comparison }: { comparison: Comparison }) {
  if (!comparison.comparable) return <p className={styles.sentence}>{verdictSentence(comparison)}</p>
  const { verdict } = comparison
  const tone = verdict === 'regressed' ? styles.regressed : verdict === 'improved' ? styles.improved : ''
  return (
    <p className={styles.sentence}>
      <span className={`${styles.label} ${tone}`}>
        {verdict === 'regressed' && <Glyph kind="down" />}
        {verdict === 'improved' && <Glyph kind="up" />}
        {VERDICT_LABEL[verdict]}
      </span>
      : {verdictDetail(comparison)}
    </p>
  )
}

function Warnings({ warnings }: { warnings: string[] }) {
  if (warnings.length === 0) return null
  return (
    <section className={styles.warnings} aria-label="Warnings">
      <h2>
        <Glyph kind="error" />
        Read this comparison with care
      </h2>
      <ul>
        {warnings.map((warning) => (
          <li key={warning}>{warning}</li>
        ))}
      </ul>
    </section>
  )
}

/** Hue and triangle only where an interval shows the change is not noise. */
function metricDirection(metric: Metric): Direction {
  if (metric.ci === null || (metric.ci[0] <= 0 && metric.ci[1] >= 0)) return 'neutral'
  return metric.delta > 0 === metric.higher_is_better ? 'better' : 'worse'
}

function MetricsTable({ metrics }: { metrics: Metric[] }) {
  return (
    <table className={`data-table static-head ${styles.metrics}`}>
      <thead>
        <tr>
          <th scope="col">Metric</th>
          <th scope="col" className="num">
            Baseline
          </th>
          <th scope="col" className="num">
            Candidate
          </th>
          <th scope="col" className="num">
            Delta
          </th>
          <th scope="col" className="num">
            95% interval
          </th>
        </tr>
      </thead>
      <tbody>
        {metrics.map((metric) => (
          <tr key={metric.name}>
            <th scope="row">{metric.label}</th>
            <td className="num">{formatMetricValue(metric.baseline, metric.unit)}</td>
            <td className="num">{formatMetricValue(metric.candidate, metric.unit)}</td>
            <td className="num">
              <Change text={formatMetricDelta(metric.delta, metric.unit)} direction={metricDirection(metric)} />
            </td>
            <td className={`num ${metric.ci ? '' : 'quiet'}`}>{formatMetricInterval(metric.ci, metric.unit)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function SideCell({ side, trials }: { side: CaseSide; trials: Trial[] | undefined | null }) {
  return (
    <span className={styles.side}>
      <span className={styles.fraction}>
        {side.passes}/{side.trials}
      </span>
      {trials ? <TrialStrip trials={trials} /> : <TrialStripPlaceholder trials={side.trials} />}
    </span>
  )
}

function caseDirection(status: CaseStatus): Direction {
  return status === 'regressed' ? 'worse' : status === 'improved' ? 'better' : 'neutral'
}

interface CaseTableProps {
  cases: ComparedCase[]
  state: CompareState
  baselineTrials: TrialsById
  candidateTrials: TrialsById
}

function CaseTable({ cases, state, baselineTrials, candidateTrials }: CaseTableProps) {
  const hrefFor = (id: string) => caseHref(state.candidate, id, { vs: state.baseline })
  const { cursor, setCursor, bodyRef } = useRowCursor({
    count: cases.length,
    onOpen: (index) => navigate(hrefFor(cases[index]!.id)),
  })

  return (
    <table className={`data-table ${styles.cases}`}>
      <thead>
        <tr>
          <th scope="col">Case</th>
          <th scope="col">Tags</th>
          <th scope="col">Baseline</th>
          <th scope="col">Candidate</th>
          <th scope="col" className="num">
            Delta, pts
          </th>
          <th scope="col">Status</th>
          <th scope="col" className="num">
            p
          </th>
        </tr>
      </thead>
      <tbody ref={bodyRef}>
        {cases.map((c, index) => (
          <tr key={c.id} data-cursor={index === cursor} onMouseDown={() => setCursor(index)}>
            <td>
              <a className="cell-link" href={hrefFor(c.id)}>
                {c.id}
              </a>
            </td>
            <td className="tags">{c.tags.join(', ')}</td>
            <td>
              <SideCell side={c.baseline} trials={baselineTrials && baselineTrials.get(c.id)} />
            </td>
            <td>
              <SideCell side={c.candidate} trials={candidateTrials && candidateTrials.get(c.id)} />
            </td>
            <td className="num">
              {c.delta === 0 ? (
                <span className="quiet">0.0</span>
              ) : (
                <Change text={formatSignedPoints(c.delta)} direction={caseDirection(c.status)} />
              )}
            </td>
            <td>
              <StatusLabel status={c.status} />
            </td>
            <td className={`num ${c.status === 'unchanged' ? 'quiet' : ''}`}>{formatPValue(c.p_value)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

interface CompareViewProps {
  comparison: Comparison
  state: CompareState
  baselineTrials: TrialsById
  candidateTrials: TrialsById
}

function CompareView({ comparison, state, baselineTrials, candidateTrials }: CompareViewProps) {
  const update = (patch: Partial<CompareState>) => navigate(compareHref({ ...state, ...patch }), { replace: true })
  const setStatus = (status: StatusFilter) => update({ status: state.status === status ? 'all' : status })

  useHotkeys({
    Escape: () => navigate(runsHref({ q: '', sort: 'created', dir: 'desc', selected: [state.baseline, state.candidate] })),
  })

  const { counts } = comparison
  const visible = comparison.cases.filter(
    (c) => (state.status === 'all' || c.status === state.status) && (state.tag === '' || c.tags.includes(state.tag)),
  )
  const unpaired = [
    comparison.only_in_baseline.length > 0 ? `${plural(comparison.only_in_baseline.length, 'case')} only in baseline` : '',
    comparison.only_in_candidate.length > 0 ? `${plural(comparison.only_in_candidate.length, 'case')} only in candidate` : '',
  ].filter(Boolean)

  return (
    <div className="page">
      <ContextBar comparison={comparison} state={state} />

      <section className={styles.verdict} aria-label="Verdict">
        <Warnings warnings={comparison.warnings} />
        <h1 className="sr-only">
          Compare {shortRunId(state.baseline)} with {shortRunId(state.candidate)}
        </h1>
        <VerdictSentence comparison={comparison} />
        {comparison.comparable && (
          <DeltaPlot
            delta={comparison.delta}
            ci={comparison.ci}
            margin={comparison.margin}
            verdict={comparison.verdict}
            label={verdictSentence(comparison)}
          />
        )}
        <p className={styles.counts}>
          {STATUSES.map((status, index) => (
            <span key={status}>
              <button
                type="button"
                className={styles.countButton}
                aria-pressed={state.status === status}
                title={`Show only ${status} cases`}
                onClick={() => setStatus(status)}
              >
                {counts[status]} {status}
              </button>
              {index < STATUSES.length - 1 && ','}
            </span>
          ))}
          <span className="quiet">
            of {plural(comparison.n_paired, 'paired case')}
            {unpaired.length > 0 && `. ${unpaired.join(', ')}`}
          </span>
        </p>
      </section>

      <h2 className="section-title">Metrics</h2>
      <MetricsTable metrics={comparison.metrics} />

      <div className={`toolbar ${styles.casesBar}`}>
        <h2 className="toolbar-title">Cases</h2>
        <TagFilter tags={uniqueTags(comparison.cases)} value={state.tag} onChange={(tag) => update({ tag })} />
        <span className="quiet">
          {visible.length === comparison.cases.length
            ? 'Worst regression first'
            : `${visible.length} of ${comparison.cases.length} shown`}
        </span>
        {(state.status !== 'all' || state.tag !== '') && (
          <button type="button" className="btn" onClick={() => update({ status: 'all', tag: '' })}>
            Clear filters
          </button>
        )}
      </div>
      <CaseTable cases={visible} state={state} baselineTrials={baselineTrials} candidateTrials={candidateTrials} />
      {visible.length === 0 && <p className={styles.noMatch}>No case matches these filters.</p>}
    </div>
  )
}

function CompareSkeleton() {
  return (
    <div className="page" aria-busy="true">
      <div className={styles.context}>
        <Bone width="60%" />
      </div>
      <div className={styles.verdict}>
        <p className={styles.sentence}>
          <Bone width="min(640px, 80%)" />
        </p>
        <div className={styles.plotSpace} />
      </div>
      <TableSkeleton columns={CASE_COLUMNS} rows={12} />
    </div>
  )
}

export function CompareScreen({ query }: { query: URLSearchParams }) {
  const state = decodeCompareState(query)
  const comparison = useComparison(state.baseline || null, state.candidate || null)
  const baselineRun = useRun(state.baseline || null)
  const candidateRun = useRun(state.candidate || null)

  if (!state.baseline || !state.candidate) {
    return (
      <div className="page">
        <EmptyState title="Nothing to compare yet">
          A comparison needs a baseline and a candidate. Select two runs in the <a href="#/">runs table</a> and press
          Compare.
        </EmptyState>
      </div>
    )
  }
  if (comparison.status === 'loading') return <CompareSkeleton />
  if (comparison.status === 'error') {
    return (
      <div className="page">
        <ErrorState error={comparison.error} missing="One of these runs does not exist, so they cannot be compared." />
      </div>
    )
  }

  return (
    <CompareView
      comparison={comparison.data}
      state={state}
      baselineTrials={trialsById(baselineRun)}
      candidateTrials={trialsById(candidateRun)}
    />
  )
}
