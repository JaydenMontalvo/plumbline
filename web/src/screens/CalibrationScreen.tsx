import { useCalibration } from '../api/resources'
import { IntervalBar } from '../components/IntervalBar'
import { Outcome } from '../components/Outcome'
import { Bone, EmptyState, ErrorState, type SkeletonColumn, TableSkeleton } from '../components/States'
import { useHotkeys } from '../hooks/useHotkeys'
import { navigate } from '../hooks/useLocation'
import { useRowCursor } from '../hooks/useRowCursor'
import {
  formatCoefficient,
  formatCount,
  formatPercent,
  formatPointsInterval,
  formatTimestamp,
  plural,
  shortRunId,
} from '../lib/format'
import { caseHref, runHref } from '../lib/urlState'
import type { Calibration, Disagreement, Interval } from '../types'
import styles from './CalibrationScreen.module.css'

const DISAGREEMENT_COLUMNS: SkeletonColumn[] = [
  { label: 'Case', width: 180 },
  { label: 'Trial', width: 12, numeric: true },
  { label: 'Judge', width: 40 },
  { label: 'Human', width: 40 },
  { label: 'Judge rationale', width: 380 },
]

function Sentence({ report }: { report: Calibration }) {
  if (report.corrected_pass_rate === null) {
    return (
      <p className={styles.sentence}>
        The judge is no better than chance on these labels, so its pass rates cannot be corrected. Fix the rubric or
        change the judge.
      </p>
    )
  }
  return (
    <p className={styles.sentence}>
      Across all {formatCount(report.n_judged)} judged outputs in the run the judge reports{' '}
      <strong>{formatPercent(report.observed_pass_rate)}</strong>. Corrected for its error rates the estimate is{' '}
      <strong>{formatPercent(report.corrected_pass_rate)}</strong>
      {report.corrected_ci && ` (95% CI ${formatPointsInterval(report.corrected_ci)})`}.
    </p>
  )
}

function ConfusionMatrix({ report }: { report: Calibration }) {
  const { tp, fp, fn, tn } = report.confusion
  return (
    <table className={styles.confusion}>
      <caption className="sr-only">Judge verdicts against human labels</caption>
      <thead>
        <tr>
          <td className={styles.corner} />
          <th scope="col">Human pass</th>
          <th scope="col">Human fail</th>
          <th scope="col">Total</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <th scope="row">Judge pass</th>
          <td className={styles.agree}>{tp}</td>
          <td className={styles.disagree}>
            {fp}
            <span className={styles.cellNote}>false pass</span>
          </td>
          <td className={styles.total}>{tp + fp}</td>
        </tr>
        <tr>
          <th scope="row">Judge fail</th>
          <td className={styles.disagree}>
            {fn}
            <span className={styles.cellNote}>false fail</span>
          </td>
          <td className={styles.agree}>{tn}</td>
          <td className={styles.total}>{fn + tn}</td>
        </tr>
        <tr>
          <th scope="row">Total</th>
          <td className={styles.total}>{tp + fn}</td>
          <td className={styles.total}>{fp + tn}</td>
          <td className={styles.total}>{report.n}</td>
        </tr>
      </tbody>
    </table>
  )
}

interface Measure {
  label: string
  value: string
  estimate: number
  ci: Interval | null
  /** Shown as a ratio in percent, or as a plain coefficient. */
  percent: boolean
  /** Null for measures that are not drawn as a bar. */
  domain: Interval | null
  note: string
}

function measures(report: Calibration): Measure[] {
  const ratio = (label: string, estimate: number, ci: Interval | null, note: string): Measure => ({
    label,
    value: formatPercent(estimate),
    estimate,
    ci,
    percent: true,
    domain: ci ? [0, 1] : null,
    note,
  })
  const independent = 'The interval treats labelled outputs as independent.'
  return [
    ratio('Agreement', report.agreement, null, 'Share of outputs where judge and human gave the same verdict.'),
    {
      label: "Cohen's kappa",
      value: formatCoefficient(report.kappa),
      estimate: report.kappa,
      ci: report.kappa_ci,
      percent: false,
      domain: [-1, 1],
      note: 'Agreement beyond chance. 0 is chance, 1 is perfect. Drawn from \u22121 to 1 with 0 marked.',
    },
    ratio('Sensitivity', report.sensitivity, report.sensitivity_ci, `Judge passes what humans pass. ${independent}`),
    ratio('Specificity', report.specificity, report.specificity_ci, `Judge fails what humans fail. ${independent}`),
    ratio('False pass rate', report.false_pass_rate, null, 'Human-failed outputs the judge let through.'),
    ratio('False fail rate', report.false_fail_rate, null, 'Human-passed outputs the judge rejected.'),
  ]
}

function intervalText(measure: Measure): string {
  if (!measure.ci) return 'n/a'
  return measure.percent
    ? formatPointsInterval(measure.ci)
    : `${formatCoefficient(measure.ci[0])} to ${formatCoefficient(measure.ci[1])}`
}

function MeasuresTable({ report }: { report: Calibration }) {
  return (
    <table className="data-table static-head">
      <thead>
        <tr>
          <th scope="col">Measure</th>
          <th scope="col" className="num">
            Value
          </th>
          <th scope="col" className="num">
            95% interval
          </th>
          <th scope="col">Interval</th>
          <th scope="col">Meaning</th>
        </tr>
      </thead>
      <tbody>
        {measures(report).map((measure) => (
          <tr key={measure.label}>
            <th scope="row">{measure.label}</th>
            <td className="num">{measure.value}</td>
            <td className={`num ${measure.ci ? '' : 'quiet'}`}>{intervalText(measure)}</td>
            <td className={styles.barCell}>
              {measure.domain && (
                <IntervalBar
                  value={measure.estimate}
                  ci={measure.ci}
                  domain={measure.domain}
                  width={124}
                  label={`${measure.label} ${measure.value}${measure.ci ? `, 95% interval ${intervalText(measure)}` : ''}`}
                />
              )}
            </td>
            <td className={`wrap ${styles.measureNote}`}>{measure.note}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function DisagreementsTable({ runId, rows }: { runId: string; rows: Disagreement[] }) {
  // `trial` is a zero-based index into the case's trials; people count from one.
  const hrefFor = (row: Disagreement) => caseHref(runId, row.case_id, { trial: row.trial })
  const { cursor, setCursor, bodyRef } = useRowCursor({
    count: rows.length,
    onOpen: (index) => navigate(hrefFor(rows[index]!)),
  })

  return (
    <table className="data-table">
      <thead>
        <tr>
          <th scope="col">Case</th>
          <th scope="col" className="num">
            Trial
          </th>
          <th scope="col">Judge</th>
          <th scope="col">Human</th>
          <th scope="col">Judge rationale</th>
        </tr>
      </thead>
      <tbody ref={bodyRef}>
        {rows.map((row, index) => (
          <tr
            key={`${row.case_id}:${row.trial}`}
            data-cursor={index === cursor}
            onMouseDown={() => setCursor(index)}
          >
            <td>
              <a className="cell-link" href={hrefFor(row)}>
                {row.case_id}
              </a>
            </td>
            <td className="num">{row.trial + 1}</td>
            <td>
              <Outcome kind={row.judge_passed ? 'pass' : 'fail'} />
            </td>
            <td>
              <Outcome kind={row.human_passed ? 'pass' : 'fail'} />
            </td>
            <td className={`wrap ${styles.rationale}`}>{row.judge_reason}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function CalibrationView({ report }: { report: Calibration }) {
  useHotkeys({ Escape: () => navigate('#/') })

  return (
    <div className="page">
      <header className={styles.header}>
        <h1 className={styles.title}>Judge calibration</h1>
        <p className={styles.meta}>
          <span className="mono">{report.judge.model}</span> via {report.judge.provider}, rubric{' '}
          <span className="mono">{report.judge.rubric_hash}</span>, checked against{' '}
          {plural(report.n, 'human label')} on run{' '}
          <a className="cell-link" href={runHref(report.run_id)} title={report.run_id}>
            {shortRunId(report.run_id)}
          </a>
          , {formatTimestamp(report.created_at)}
        </p>
      </header>

      <Sentence report={report} />
      <p className={styles.explain}>
        A judge that passes bad outputs inflates the pass rate, and one that fails good outputs deflates it. The
        correction uses the judge&apos;s measured sensitivity and specificity to undo both. On the{' '}
        {formatCount(report.n)} labelled outputs alone the judge passed {formatPercent(report.sample_pass_rate)}.
      </p>

      <div className={styles.grid}>
        <div>
          <h2 className="section-title">Confusion matrix</h2>
          <ConfusionMatrix report={report} />
        </div>
        <div>
          <h2 className="section-title">Agreement measures</h2>
          <MeasuresTable report={report} />
        </div>
      </div>

      <h2 className="section-title">Disagreements, {report.disagreements.length}</h2>
      {report.disagreements.length === 0 ? (
        <p className="quiet">The judge and the human labels agree on every output.</p>
      ) : (
        <DisagreementsTable runId={report.run_id} rows={report.disagreements} />
      )}
    </div>
  )
}

function CalibrationSkeleton() {
  return (
    <div className="page" aria-busy="true">
      <div className={styles.header}>
        <Bone width={140} />
      </div>
      <p className={styles.sentence}>
        <Bone width="min(680px, 80%)" />
      </p>
      <h2 className="section-title">Disagreements</h2>
      <TableSkeleton columns={DISAGREEMENT_COLUMNS} rows={5} />
    </div>
  )
}

export function CalibrationScreen() {
  const report = useCalibration()

  if (report.status === 'loading') return <CalibrationSkeleton />
  if (report.status === 'error') {
    if (report.error.status === 404) {
      return (
        <div className="page">
          <EmptyState
            title="No calibration report yet"
            commands={['plumb labels latest -n 50', 'plumb calibrate labels.csv']}
          >
            Calibration checks the AI judge against verdicts you give by hand, then reports how often the two agree
            and corrects the pass rate for the judge&apos;s mistakes. Export a sample of outputs from the latest run, mark
            each one pass or fail, then build the report:
          </EmptyState>
        </div>
      )
    }
    return (
      <div className="page">
        <ErrorState error={report.error} />
      </div>
    )
  }
  return <CalibrationView report={report.data} />
}
