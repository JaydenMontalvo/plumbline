import type { Comparison, RunHeader } from '../types'
import {
  formatMetricDelta,
  formatMetricInterval,
  formatMetricValue,
  formatPValue,
  plural,
  shortHash,
  shortRunId,
} from './format'
import { coverageNote, verdictSentence } from './verdict'

const MAX_LISTED_CASES = 10

// The tables reuse the viewer's formatters; swap their typographic minus for
// the plain one the CLI prints.
function ascii(text: string): string {
  return text.replaceAll('\u2212', '-')
}

function runLine(role: string, run: RunHeader): string {
  const commit = run.git ? `, commit \`${shortHash(run.git.commit)}\`${run.git.dirty ? ' (dirty)' : ''}` : ''
  return `- ${role}: \`${shortRunId(run.id)}\` ${run.variant.name} on ${run.variant.model}${commit}`
}

function table(header: string[], rows: string[][]): string[] {
  return [
    `| ${header.join(' | ')} |`,
    `| ${header.map(() => '---').join(' | ')} |`,
    ...rows.map((row) => `| ${row.join(' | ')} |`),
  ]
}

/** A compact summary of a comparison for a pull request comment. */
export function comparisonMarkdown(comparison: Comparison): string {
  const { baseline, candidate, counts } = comparison
  const lines: string[] = [
    `**plumbline, ${baseline.suite}.** ${verdictSentence(comparison)}`,
    '',
    runLine('Baseline', baseline),
    runLine('Candidate', candidate),
    `- ${plural(comparison.n_paired, 'paired case')}: ${counts.regressed} regressed, ${counts.improved} improved, ${counts.unchanged} unchanged`,
  ]

  const coverage = coverageNote(comparison)
  if (coverage) lines.push(`- ${coverage}`)
  for (const warning of comparison.warnings) lines.push(`- Warning: ${warning}`)

  if (comparison.metrics.length > 0) {
    lines.push(
      '',
      ...table(
        ['Metric', 'Baseline', 'Candidate', 'Delta', '95% CI'],
        comparison.metrics.map((metric) => [
          metric.label,
          formatMetricValue(metric.baseline, metric.unit),
          formatMetricValue(metric.candidate, metric.unit),
          formatMetricDelta(metric.delta, metric.unit),
          formatMetricInterval(metric.ci, metric.unit),
        ]),
      ),
    )
  }

  const regressed = comparison.cases.filter((c) => c.status === 'regressed')
  if (regressed.length > 0) {
    lines.push(
      '',
      ...table(
        ['Regressed case', 'Baseline', 'Candidate', 'p'],
        regressed
          .slice(0, MAX_LISTED_CASES)
          .map((c) => [
            `\`${c.id}\``,
            `${c.baseline.passes}/${c.baseline.trials}`,
            `${c.candidate.passes}/${c.candidate.trials}`,
            formatPValue(c.p_value),
          ]),
      ),
    )
    if (regressed.length > MAX_LISTED_CASES) {
      lines.push('', `and ${regressed.length - MAX_LISTED_CASES} more regressed cases.`)
    }
  }

  return ascii(lines.join('\n')) + '\n'
}
