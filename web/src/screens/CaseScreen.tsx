import { type Resource, useComparison, useRun } from '../api/resources'
import { Outcome } from '../components/Outcome'
import { Segmented } from '../components/Segmented'
import { Bone, EmptyState, ErrorState } from '../components/States'
import { TrialPicker, trialOutcome } from '../components/TrialStrip'
import { WordDiff } from '../components/WordDiff'
import { useHotkeys } from '../hooks/useHotkeys'
import { navigate } from '../hooks/useLocation'
import { formatCost, formatCount, formatDuration, shortRunId } from '../lib/format'
import { flaggedNeighbours, isFailing } from '../lib/runs'
import { caseHref, type CaseState, compareHref, decodeCaseState, runHref } from '../lib/urlState'
import type { Comparison, Run, RunCase, Trial } from '../types'
import styles from './CaseScreen.module.css'

interface Side {
  role: string
  run: Run
  runCase: RunCase
  trialIndex: number
  trial: Trial
  onSelect: (index: number) => void
}

function displayValue(value: unknown): string {
  return typeof value === 'string' ? value : JSON.stringify(value, null, 2)
}

function InputPane({ runCase }: { runCase: RunCase }) {
  const vars = Object.entries(runCase.vars)
  return (
    <section className={styles.pane} aria-labelledby="pane-input">
      <h2 id="pane-input" className={styles.paneTitle}>
        Vars
      </h2>
      {vars.length === 0 ? (
        <p className="quiet">This case has no template variables.</p>
      ) : (
        <dl className={styles.vars}>
          {vars.map(([name, value]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{displayValue(value)}</dd>
            </div>
          ))}
        </dl>
      )}
      <h2 className={styles.paneTitle}>Expected</h2>
      {runCase.expected === null ? (
        <p className="quiet">No reference answer.</p>
      ) : (
        <pre className={styles.expected}>{runCase.expected}</pre>
      )}
    </section>
  )
}

/** A harness failure. When only the judge failed, the model's output survives. */
function ErrorNote({ trial, role }: { trial: Trial; role?: string }) {
  if (trial.error === null) return null
  return (
    <div className={styles.errorNote}>
      <Outcome kind="error" label={role ? `${role}: harness error` : 'Harness error'} />
      <code>{trial.error}</code>
      {hasOutput(trial)
        ? 'The model answered but grading did not finish, so this trial is excluded from pass rates.'
        : 'The model was not at fault, so this trial is excluded from pass rates.'}
    </div>
  )
}

function hasOutput(trial: Trial): boolean {
  return trial.error === null || trial.output !== ''
}

function TrialOutput({ trial }: { trial: Trial }) {
  return (
    <>
      <ErrorNote trial={trial} />
      {hasOutput(trial) && <pre className={styles.output}>{trial.output}</pre>}
    </>
  )
}

function TrialRow({ side }: { side: Side }) {
  const { run, runCase, trialIndex, trial } = side
  return (
    <>
      <span className={styles.role}>{side.role}</span>
      <span className={styles.runRef}>
        <a className="cell-link" href={runHref(run.id)} title={run.id}>
          {shortRunId(run.id)}
        </a>{' '}
        {run.variant.name}, <span className="mono">{run.variant.model}</span>
      </span>
      <TrialPicker
        trials={runCase.trials}
        selected={trialIndex}
        onSelect={side.onSelect}
        label={`${side.role} trial`}
      />
      <span className={styles.trialState}>
        Trial {trialIndex + 1} of {runCase.trials.length}
        <Outcome kind={trialOutcome(trial)} />
      </span>
    </>
  )
}

interface OutputPaneProps {
  primary: Side
  baseline: Side | null
  state: CaseState
  onView: (view: CaseState['view']) => void
  note: string | null
}

function OutputPane({ primary, baseline, state, onView, note }: OutputPaneProps) {
  const canDiff = baseline !== null && hasOutput(baseline.trial) && hasOutput(primary.trial)

  return (
    <section className={styles.pane} aria-labelledby="pane-output">
      <h2 id="pane-output" className={styles.paneTitle}>
        {baseline ? 'Output diff' : 'Output'}
      </h2>
      {note && <p className={styles.note}>{note}</p>}
      <div className={styles.trialRows}>
        {baseline && <TrialRow side={baseline} />}
        <TrialRow side={primary} />
      </div>

      {baseline === null && <TrialOutput trial={primary.trial} />}
      {baseline !== null && canDiff && (
        <>
          <ErrorNote trial={baseline.trial} role="Baseline" />
          <ErrorNote trial={primary.trial} role="Candidate" />
          <div className={styles.diffBar}>
            <span className="quiet">Word-level diff, baseline to candidate</span>
            <Segmented
              label="Diff layout"
              value={state.view}
              onChange={onView}
              options={[
                { value: 'inline', label: 'Inline' },
                { value: 'split', label: 'Side by side' },
              ]}
            />
          </div>
          <WordDiff before={baseline.trial.output} after={primary.trial.output} view={state.view} />
        </>
      )}
      {baseline !== null && !canDiff && (
        <div className={styles.fallback}>
          <TrialOutput trial={baseline.trial} />
          <TrialOutput trial={primary.trial} />
        </div>
      )}
    </section>
  )
}

function GradeList({ side, showRole }: { side: Side; showRole: boolean }) {
  const { trial } = side
  return (
    <>
      <h2 className={styles.paneTitle}>
        {showRole ? `${side.role} grades, trial ${side.trialIndex + 1}` : `Grades, trial ${side.trialIndex + 1}`}
      </h2>
      {trial.error !== null && (
        <p className={styles.gradeNote}>
          {trial.grades.length === 0
            ? 'Not graded. The trial errored before any grader ran.'
            : 'Partly graded. The checks below ran before the trial errored, so it has no verdict.'}
        </p>
      )}
      {(trial.error === null || trial.grades.length > 0) && (
        <>
          {trial.error === null && (
            <div className={styles.overall}>
              <Outcome kind={trial.passed ? 'pass' : 'fail'} label={trial.passed ? 'All graders passed' : 'Failed'} />
              <span className={styles.score}>score {trial.score.toFixed(2)}</span>
            </div>
          )}
          <ul>
            {trial.grades.map((grade) => (
              <li key={grade.grader} className={styles.grade}>
                <div className={styles.gradeHead}>
                  <Outcome kind={grade.passed ? 'pass' : 'fail'} />
                  <span className={styles.grader}>
                    {grade.grader}
                    <span
                      className={styles.graderKind}
                      title={
                        grade.type === 'rubric'
                          ? 'Graded by the judge model against a rubric'
                          : `Checked by code (${grade.type})`
                      }
                    >
                      {grade.type === 'rubric' ? 'judge' : 'code'}
                    </span>
                  </span>
                  <span className={styles.score}>{grade.score.toFixed(2)}</span>
                </div>
                {grade.reason && (
                  <p className={styles.reason}>
                    {grade.type === 'rubric' && <span className={styles.reasonLabel}>Judge rationale</span>}
                    {grade.reason}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  )
}

function TrialStats({ side, showRole }: { side: Side; showRole: boolean }) {
  const { trial } = side
  const tokens =
    trial.tokens_in !== null && trial.tokens_out !== null
      ? `${formatCount(trial.tokens_in)} tokens in, ${formatCount(trial.tokens_out)} out`
      : 'tokens not reported'
  return (
    <span>
      {showRole ? `${side.role} trial ${side.trialIndex + 1}` : `Trial ${side.trialIndex + 1}`}:{' '}
      {trial.error !== null && !hasOutput(trial) ? (
        'errored, no usage recorded'
      ) : (
        <span className="mono">
          {formatDuration(trial.latency_ms)}, {tokens}
          {trial.cost_usd !== null && `, ${formatCost(trial.cost_usd)}`}
        </span>
      )}
    </span>
  )
}

function pickTrial(runCase: RunCase, index: number): { trialIndex: number; trial: Trial } | null {
  const trialIndex = Math.min(index, runCase.trials.length - 1)
  const trial = runCase.trials[trialIndex]
  return trial ? { trialIndex, trial } : null
}

interface CaseViewProps {
  run: Run
  runCase: RunCase
  baselineRun: Run | null
  comparison: Comparison | null
  state: CaseState
}

function CaseView({ run, runCase, baselineRun, comparison, state }: CaseViewProps) {
  const comparing = state.vs !== ''
  const hrefWith = (patch: Partial<CaseState>, caseId = runCase.id) => caseHref(run.id, caseId, { ...state, ...patch })
  const update = (patch: Partial<CaseState>) => navigate(hrefWith(patch), { replace: true })

  // Inside a comparison the bracket keys walk regressed cases in the
  // comparison's order; on a single run they walk failing cases.
  const flagLabel = comparing ? 'regressed' : 'failing'
  const order = comparing ? (comparison?.cases.map((c) => c.id) ?? []) : run.cases.map((c) => c.id)
  const flagged = new Set(
    comparing
      ? (comparison?.cases.filter((c) => c.status === 'regressed').map((c) => c.id) ?? [])
      : run.cases.filter(isFailing).map((c) => c.id),
  )
  const { previous, next } = flaggedNeighbours(order, flagged, runCase.id)
  const goTo = (caseId: string | null) => {
    if (caseId) navigate(hrefWith({ trial: 0, vsTrial: 0 }, caseId))
  }
  const parentHref = comparing
    ? compareHref({ baseline: state.vs, candidate: run.id, status: 'all', tag: '' })
    : runHref(run.id)

  useHotkeys({
    '[': () => goTo(previous),
    ']': () => goTo(next),
    Escape: () => navigate(parentHref),
  })

  const picked = pickTrial(runCase, state.trial)
  if (!picked) {
    return (
      <div className="page">
        <EmptyState title="This case has no trials">The run file lists the case without any trial results.</EmptyState>
      </div>
    )
  }

  const primary: Side = {
    role: comparing ? 'Candidate' : 'Run',
    run,
    runCase,
    ...picked,
    onSelect: (trial) => update({ trial }),
  }

  const baselineCase = baselineRun?.cases.find((c) => c.id === runCase.id)
  const baselinePicked = baselineCase ? pickTrial(baselineCase, state.vsTrial) : null
  const baseline: Side | null =
    baselineRun && baselineCase && baselinePicked
      ? {
          role: 'Baseline',
          run: baselineRun,
          runCase: baselineCase,
          ...baselinePicked,
          onSelect: (vsTrial) => update({ vsTrial }),
        }
      : null
  const note = comparing && !baseline ? 'This case is not in the baseline run, so there is nothing to diff against.' : null
  const sides = baseline ? [baseline, primary] : [primary]

  return (
    <div className={styles.screen}>
      <header className={styles.header}>
        <div className={styles.heading}>
          <nav className={styles.crumbs} aria-label="Breadcrumb">
            <a href="#/">Runs</a>
            <span aria-hidden="true">/</span>
            <a href={parentHref}>
              {comparing
                ? `Compare ${shortRunId(state.vs)} with ${shortRunId(run.id)}`
                : `Run ${shortRunId(run.id)}`}
            </a>
          </nav>
          <div className={styles.titleRow}>
            <h1 className={styles.title}>{runCase.id}</h1>
            <span className="tags">{runCase.tags.join(', ')}</span>
          </div>
        </div>
        <div className={styles.nav}>
          <button type="button" className="btn" disabled={!previous} onClick={() => goTo(previous)}>
            <kbd>[</kbd> Previous {flagLabel}
          </button>
          <button type="button" className="btn" disabled={!next} onClick={() => goTo(next)}>
            Next {flagLabel} <kbd>]</kbd>
          </button>
        </div>
      </header>

      <div className={styles.panes}>
        <InputPane runCase={runCase} />
        <OutputPane
          primary={primary}
          baseline={baseline}
          state={state}
          onView={(view) => update({ view })}
          note={note}
        />
        <section className={styles.pane} aria-label="Grades">
          {sides.map((side) => (
            <GradeList key={side.role} side={side} showRole={baseline !== null} />
          ))}
        </section>
      </div>

      <footer className={styles.footer}>
        {sides.map((side) => (
          <TrialStats key={side.role} side={side} showRole={baseline !== null} />
        ))}
      </footer>
    </div>
  )
}

function CaseSkeleton() {
  return (
    <div className={styles.screen} aria-busy="true">
      <div className={styles.header}>
        <Bone width={240} />
      </div>
      <div className={styles.panes}>
        {[150, 320, 180].map((width) => (
          <div key={width} className={styles.pane}>
            <Bone width={60} />
            <p>
              <Bone width={width} />
            </p>
            <p>
              <Bone width={width * 0.7} />
            </p>
          </div>
        ))}
      </div>
      <div className={styles.footer}>
        <Bone width={260} />
      </div>
    </div>
  )
}

function firstError(...resources: Resource<unknown>[]) {
  for (const resource of resources) {
    if (resource.status === 'error') return resource.error
  }
  return null
}

interface CaseScreenProps {
  runId: string
  caseId: string
  query: URLSearchParams
}

export function CaseScreen({ runId, caseId, query }: CaseScreenProps) {
  const state = decodeCaseState(query)
  const run = useRun(runId)
  const baselineRun = useRun(state.vs || null)
  const comparison = useComparison(state.vs || null, state.vs ? runId : null)

  const error = firstError(run, ...(state.vs ? [baselineRun] : []))
  if (error) {
    return (
      <div className="page">
        <ErrorState error={error} missing="This run does not exist." />
      </div>
    )
  }
  if (run.status !== 'ready' || (state.vs && baselineRun.status !== 'ready')) return <CaseSkeleton />

  const runCase = run.data.cases.find((c) => c.id === caseId)
  if (!runCase) {
    return (
      <div className="page">
        <EmptyState title="Case not found">
          Run {shortRunId(runId)} has no case with the id {caseId}. <a href={runHref(runId)}>Back to the run</a>.
        </EmptyState>
      </div>
    )
  }

  return (
    <CaseView
      run={run.data}
      runCase={runCase}
      baselineRun={baselineRun.status === 'ready' ? baselineRun.data : null}
      comparison={comparison.status === 'ready' ? comparison.data : null}
      state={state}
    />
  )
}
