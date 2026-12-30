import { useRef } from 'react'
import { useRuns } from '../api/resources'
import { CommitRef } from '../components/CommitRef'
import { IntervalBar } from '../components/IntervalBar'
import { SortHeader } from '../components/SortHeader'
import { EmptyState, ErrorState, type SkeletonColumn, TableSkeleton } from '../components/States'
import { useHotkeys } from '../hooks/useHotkeys'
import { navigate } from '../hooks/useLocation'
import { useRowCursor } from '../hooks/useRowCursor'
import {
  formatAge,
  formatCost,
  formatDuration,
  formatPercent,
  formatPointsInterval,
  formatTimestamp,
  plural,
  shortRunId,
} from '../lib/format'
import { comparePair } from '../lib/runs'
import {
  compareHref,
  decodeRunsState,
  runHref,
  type RunSortKey,
  type RunsState,
  runsHref,
} from '../lib/urlState'
import type { RunHeader } from '../types'
import styles from './RunsScreen.module.css'

const SORT_VALUE: Record<RunSortKey, (run: RunHeader) => string | number> = {
  created: (run) => run.created_at,
  suite: (run) => run.suite,
  variant: (run) => run.variant.name,
  model: (run) => run.variant.model,
  pass_rate: (run) => run.summary.pass_rate,
  reliability: (run) => run.summary.reliability,
  flaky: (run) => run.summary.flaky_cases,
  errors: (run) => run.summary.errors,
  latency: (run) => run.summary.mean_latency_ms,
  cost: (run) => run.summary.cost_usd ?? -1,
}

const TEXT_SORTS: ReadonlySet<RunSortKey> = new Set(['suite', 'variant', 'model'])

const SKELETON: SkeletonColumn[] = [
  { label: '', width: 13 },
  { label: 'Run', width: 44 },
  { label: 'Suite', width: 90 },
  { label: 'Variant', width: 64 },
  { label: 'Model', width: 120 },
  { label: 'Commit', width: 52 },
  { label: 'Pass rate, 95% CI', width: 130, numeric: true },
  { label: 'Reliability', width: 40, numeric: true },
  { label: 'Flaky', width: 16, numeric: true },
  { label: 'Errors', width: 16, numeric: true },
  { label: 'Latency', width: 44, numeric: true },
  { label: 'Cost', width: 48, numeric: true },
  { label: 'Age', width: 20, numeric: true },
]

function matchesFilter(run: RunHeader, q: string): boolean {
  const haystack = `${run.id} ${run.suite} ${run.variant.name} ${run.variant.model}`.toLowerCase()
  return q
    .toLowerCase()
    .split(/\s+/)
    .every((word) => haystack.includes(word))
}

function sortRuns(runs: RunHeader[], state: RunsState): RunHeader[] {
  const value = SORT_VALUE[state.sort]
  const sign = state.dir === 'asc' ? 1 : -1
  return [...runs].sort((a, b) => {
    const left = value(a)
    const right = value(b)
    const order = left < right ? -1 : left > right ? 1 : 0
    return order * sign || b.created_at.localeCompare(a.created_at)
  })
}

function Count({ value }: { value: number }) {
  return <span className={value > 0 ? styles.flagged : styles.zero}>{value}</span>
}

interface RunsTableProps {
  runs: RunHeader[]
  state: RunsState
  update: (patch: Partial<RunsState>) => void
  toggle: (id: string) => void
}

function RunsTable({ runs, state, update, toggle }: RunsTableProps) {
  const { cursor, setCursor, bodyRef } = useRowCursor({
    count: runs.length,
    onOpen: (index) => navigate(runHref(runs[index]!.id)),
    onToggle: (index) => toggle(runs[index]!.id),
  })

  function onSort(key: RunSortKey) {
    const dir = state.sort === key ? (state.dir === 'asc' ? 'desc' : 'asc') : TEXT_SORTS.has(key) ? 'asc' : 'desc'
    update({ sort: key, dir })
  }

  const sortProps = { current: state.sort, dir: state.dir, onSort }
  const allSelected = runs.length > 0 && runs.every((run) => state.selected.includes(run.id))

  return (
    <table className="data-table">
      <thead>
        <tr>
          <th scope="col" className={styles.check}>
            <input
              type="checkbox"
              aria-label="Select all runs"
              checked={allSelected}
              onChange={() => update({ selected: allSelected ? [] : runs.map((run) => run.id) })}
            />
          </th>
          <th scope="col">Run</th>
          <SortHeader label="Suite" sortKey="suite" {...sortProps} />
          <SortHeader label="Variant" sortKey="variant" {...sortProps} />
          <SortHeader label="Model" sortKey="model" {...sortProps} />
          <th scope="col">Commit</th>
          <SortHeader label="Pass rate, 95% CI" sortKey="pass_rate" numeric {...sortProps} />
          <SortHeader
            label="Reliability"
            sortKey="reliability"
            numeric
            title="Share of cases that passed every trial"
            {...sortProps}
          />
          <SortHeader label="Flaky" sortKey="flaky" numeric {...sortProps} />
          <SortHeader label="Errors" sortKey="errors" numeric {...sortProps} />
          <SortHeader label="Latency" sortKey="latency" numeric {...sortProps} />
          <SortHeader label="Cost" sortKey="cost" numeric {...sortProps} />
          <SortHeader label="Age" sortKey="created" numeric {...sortProps} />
        </tr>
      </thead>
      <tbody ref={bodyRef}>
        {runs.map((run, index) => {
          const { summary } = run
          const selected = state.selected.includes(run.id)
          return (
            <tr
              key={run.id}
              data-cursor={index === cursor}
              data-selected={selected}
              onMouseDown={() => setCursor(index)}
            >
              <td className={styles.check}>
                <input
                  type="checkbox"
                  aria-label={`Select run ${shortRunId(run.id)}`}
                  checked={selected}
                  onChange={() => toggle(run.id)}
                />
              </td>
              <td>
                <a className="cell-link" href={runHref(run.id)} title={run.id}>
                  {shortRunId(run.id)}
                </a>
              </td>
              <td>{run.suite}</td>
              <td>{run.variant.name}</td>
              <td className="mono">{run.variant.model}</td>
              <td>
                <CommitRef git={run.git} />
              </td>
              <td className="num">
                <span className={styles.passRate}>
                  {formatPercent(summary.pass_rate)}
                  <IntervalBar
                    value={summary.pass_rate}
                    ci={summary.ci}
                    label={`95% interval ${formatPointsInterval(summary.ci)} percent`}
                  />
                </span>
              </td>
              <td className="num">{formatPercent(summary.reliability)}</td>
              <td className="num">
                <Count value={summary.flaky_cases} />
              </td>
              <td className="num">
                <Count value={summary.errors} />
              </td>
              <td className="num">{formatDuration(summary.mean_latency_ms)}</td>
              <td className="num">{formatCost(summary.cost_usd)}</td>
              <td className="num">
                <time dateTime={run.created_at} title={formatTimestamp(run.created_at)}>
                  {formatAge(run.created_at)}
                </time>
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

export function RunsScreen({ query }: { query: URLSearchParams }) {
  const state = decodeRunsState(query)
  const runs = useRuns()
  const filterRef = useRef<HTMLInputElement>(null)

  const all = runs.status === 'ready' ? runs.data : []
  const visible = sortRuns(
    all.filter((run) => matchesFilter(run, state.q)),
    state,
  )
  const selectedRuns = all.filter((run) => state.selected.includes(run.id))
  const [first, second] = selectedRuns
  const pair = selectedRuns.length === 2 && first && second ? comparePair(first, second) : null

  const update = (patch: Partial<RunsState>) => navigate(runsHref({ ...state, ...patch }), { replace: true })

  const toggle = (id: string) =>
    update({
      selected: state.selected.includes(id) ? state.selected.filter((other) => other !== id) : [...state.selected, id],
    })

  const compare = () => {
    if (pair) navigate(compareHref({ baseline: pair.baseline.id, candidate: pair.candidate.id, status: 'all', tag: '' }))
  }

  useHotkeys({
    c: compare,
    '/': () => filterRef.current?.focus(),
    Escape: () => {
      if (state.selected.length > 0) update({ selected: [] })
    },
  })

  return (
    <div className="page">
      <div className="toolbar">
        <h1 className="toolbar-title">Runs</h1>
        <input
          ref={filterRef}
          className={`field ${styles.filter}`}
          type="search"
          placeholder="Filter by suite, variant or model"
          aria-label="Filter runs by suite, variant or model"
          spellCheck={false}
          value={state.q}
          onChange={(event) => update({ q: event.target.value })}
        />
        {runs.status === 'ready' && (
          <span className="quiet">
            {visible.length === all.length ? plural(all.length, 'run') : `${visible.length} of ${plural(all.length, 'run')}`}
          </span>
        )}
        <span className="toolbar-spacer" />
        <span className={styles.selection} aria-live="polite">
          {pair
            ? `Baseline ${shortRunId(pair.baseline.id)}, candidate ${shortRunId(pair.candidate.id)}`
            : selectedRuns.length === 0
              ? 'Select two runs to compare'
              : `${selectedRuns.length} selected, compare needs exactly two`}
        </span>
        <button type="button" className="btn" disabled={!pair} onClick={compare}>
          Compare <kbd>c</kbd>
        </button>
      </div>

      {runs.status === 'loading' && <TableSkeleton columns={SKELETON} />}
      {runs.status === 'error' && <ErrorState error={runs.error} />}
      {runs.status === 'ready' && all.length === 0 && (
        <EmptyState title="No runs yet" commands={['plumb run suite.yaml']}>
          Each run of a suite is recorded under .plumbline/runs and listed here. Create the first one from your
          project folder:
        </EmptyState>
      )}
      {runs.status === 'ready' && all.length > 0 && (
        <>
          <RunsTable runs={visible} state={state} update={update} toggle={toggle} />
          {visible.length === 0 && <p className={styles.noMatch}>No run matches this filter.</p>}
        </>
      )}
    </div>
  )
}
