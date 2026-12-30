import { useRun } from '../api/resources'
import { CommitRef } from '../components/CommitRef'
import { Outcome } from '../components/Outcome'
import { Segmented } from '../components/Segmented'
import { Bone, ErrorState, type SkeletonColumn, TableSkeleton } from '../components/States'
import { TagFilter } from '../components/TagFilter'
import { TrialStrip } from '../components/TrialStrip'
import { useHotkeys } from '../hooks/useHotkeys'
import { navigate } from '../hooks/useLocation'
import { useRowCursor } from '../hooks/useRowCursor'
import {
  formatCost,
  formatDuration,
  formatPercent,
  formatPointsInterval,
  formatTimestamp,
  plural,
} from '../lib/format'
import { gradedTrialCount, hasErrors, isFailing, meanOverGraded, uniqueTags } from '../lib/runs'
import { type CaseFilter, caseHref, decodeRunState, runHref, type RunState } from '../lib/urlState'
import type { Run, RunCase } from '../types'
import styles from './RunScreen.module.css'

const CASE_COLUMNS: SkeletonColumn[] = [
  { label: 'Case', width: 180 },
  { label: 'Tags', width: 110 },
  { label: 'Trials', width: 96 },
  { label: 'Pass rate', width: 40, numeric: true },
  { label: 'Result', width: 50 },
  { label: 'Mean score', width: 32, numeric: true },
  { label: 'Mean latency', width: 48, numeric: true },
]

const FILTERS: Record<CaseFilter, (c: RunCase) => boolean> = {
  all: () => true,
  failing: isFailing,
  flaky: (c) => c.flaky,
  errors: hasErrors,
}

function RunHeaderBlock({ run }: { run: Run }) {
  const { summary, variant } = run
  return (
    <header className={styles.header}>
      <div className={styles.title}>
        <h1 className={styles.id}>{run.id}</h1>
        <span className="quiet">{formatTimestamp(run.created_at)}</span>
      </div>
      <dl className={styles.meta}>
        <div>
          <dt>Suite</dt>
          <dd>{run.suite}</dd>
        </div>
        <div>
          <dt>Variant</dt>
          <dd>
            {variant.name} <span className="mono quiet">{variant.prompt_hash}</span>
          </dd>
        </div>
        <div>
          <dt>Model</dt>
          <dd>
            <span className="mono">{variant.model}</span> <span className="quiet">via {variant.provider}</span>
          </dd>
        </div>
        <div>
          <dt>Commit</dt>
          <dd>
            <CommitRef git={run.git} />
            {run.git && <span className="quiet"> on {run.git.branch}</span>}
            {run.git?.dirty && <span className="quiet">, dirty</span>}
          </dd>
        </div>
        <div>
          <dt>Dataset</dt>
          <dd className="mono">{run.dataset_hash}</dd>
        </div>
        <div>
          <dt>Judge</dt>
          <dd>
            {run.judge ? (
              <>
                <span className="mono">{run.judge.model}</span>{' '}
                <span className="quiet">
                  rubric <span className="mono">{run.judge.rubric_hash}</span>
                </span>
              </>
            ) : (
              <span className="quiet">none, no model-graded checks</span>
            )}
          </dd>
        </div>
      </dl>
      <p className={styles.summary}>
        <strong>{formatPercent(summary.pass_rate)} pass rate</strong> (95% CI {formatPointsInterval(summary.ci)}) over{' '}
        {plural(summary.n_cases, 'case')} at {plural(run.trials, 'trial')} each. Reliability{' '}
        {formatPercent(summary.reliability)} (share of cases that passed every trial), {plural(summary.flaky_cases, 'flaky case')},{' '}
        {plural(summary.errors, 'errored trial')}, mean latency {formatDuration(summary.mean_latency_ms)}
        {summary.cost_usd !== null && `, cost ${formatCost(summary.cost_usd)}`}.
      </p>
    </header>
  )
}

function caseResult(c: RunCase) {
  if (gradedTrialCount(c) === 0) return <Outcome kind="error" />
  if (c.flaky) return <Outcome kind="flaky" />
  return c.pass_rate === 1 ? <Outcome kind="pass" /> : <Outcome kind="fail" />
}

function CaseTable({ runId, cases }: { runId: string; cases: RunCase[] }) {
  const { cursor, setCursor, bodyRef } = useRowCursor({
    count: cases.length,
    onOpen: (index) => navigate(caseHref(runId, cases[index]!.id)),
  })

  return (
    <table className={`data-table ${styles.cases}`}>
      <thead>
        <tr>
          <th scope="col">Case</th>
          <th scope="col">Tags</th>
          <th scope="col">Trials</th>
          <th scope="col" className="num">
            Pass rate
          </th>
          <th scope="col">Result</th>
          <th scope="col" className="num">
            Mean score
          </th>
          <th scope="col" className="num">
            Mean latency
          </th>
        </tr>
      </thead>
      <tbody ref={bodyRef}>
        {cases.map((c, index) => {
          const score = meanOverGraded(c, (trial) => trial.score)
          const latency = meanOverGraded(c, (trial) => trial.latency_ms)
          return (
            <tr key={c.id} data-cursor={index === cursor} onMouseDown={() => setCursor(index)}>
              <td>
                <a className="cell-link" href={caseHref(runId, c.id)}>
                  {c.id}
                </a>
              </td>
              <td className="tags">{c.tags.join(', ')}</td>
              <td>
                <span className={styles.side}>
                  <span className={styles.fraction}>
                    {c.passes}/{gradedTrialCount(c)}
                  </span>
                  <TrialStrip trials={c.trials} />
                </span>
              </td>
              <td className="num">{gradedTrialCount(c) === 0 ? 'n/a' : formatPercent(c.pass_rate, 0)}</td>
              <td>{caseResult(c)}</td>
              <td className="num">{score === null ? 'n/a' : score.toFixed(2)}</td>
              <td className="num">{latency === null ? 'n/a' : formatDuration(latency)}</td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

function RunView({ run, state }: { run: Run; state: RunState }) {
  const update = (patch: Partial<RunState>) => navigate(runHref(run.id, { ...state, ...patch }), { replace: true })
  useHotkeys({ Escape: () => navigate('#/') })

  const visible = run.cases.filter(
    (c) => FILTERS[state.filter](c) && (state.tag === '' || c.tags.includes(state.tag)),
  )
  const count = (filter: CaseFilter) => run.cases.filter(FILTERS[filter]).length

  return (
    <div className="page">
      <RunHeaderBlock run={run} />
      <div className="toolbar">
        <h2 className="toolbar-title">Cases</h2>
        <Segmented
          label="Filter cases"
          value={state.filter}
          onChange={(filter) => update({ filter })}
          options={[
            { value: 'all', label: 'All', count: count('all') },
            { value: 'failing', label: 'Failing', count: count('failing') },
            { value: 'flaky', label: 'Flaky', count: count('flaky') },
            { value: 'errors', label: 'Errors', count: count('errors') },
          ]}
        />
        <TagFilter tags={uniqueTags(run.cases)} value={state.tag} onChange={(tag) => update({ tag })} />
        {visible.length !== run.cases.length && (
          <span className="quiet">
            {visible.length} of {run.cases.length} shown
          </span>
        )}
      </div>
      <CaseTable runId={run.id} cases={visible} />
      {visible.length === 0 && <p className={styles.noMatch}>No case matches these filters.</p>}
    </div>
  )
}

function RunSkeleton() {
  return (
    <div className="page" aria-busy="true">
      <div className={styles.header}>
        <div className={styles.title}>
          <Bone width={220} />
        </div>
        <div className={styles.meta}>
          {Array.from({ length: 6 }, (_, index) => (
            <div key={index}>
              <Bone width={160} />
            </div>
          ))}
        </div>
        <p className={styles.summary}>
          <Bone width="min(620px, 80%)" />
        </p>
      </div>
      <div className="toolbar" />
      <TableSkeleton columns={CASE_COLUMNS} rows={12} />
    </div>
  )
}

export function RunScreen({ runId, query }: { runId: string; query: URLSearchParams }) {
  const run = useRun(runId)
  if (run.status === 'loading') return <RunSkeleton />
  if (run.status === 'error') {
    return (
      <div className="page">
        <ErrorState error={run.error} missing={`There is no run with the id ${runId}.`} />
      </div>
    )
  }
  return <RunView run={run.data} state={decodeRunState(query)} />
}
