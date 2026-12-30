import { useElementWidth } from '../hooks/useElementWidth'
import { formatPoints, formatSignedPoints } from '../lib/format'
import { symmetricScale } from '../lib/scale'
import type { Interval, Verdict } from '../types'
import styles from './DeltaPlot.module.css'

interface DeltaPlotProps {
  delta: number
  ci: Interval
  margin: number
  verdict: Verdict
  label: string
}

const HEIGHT = 124
const PAD_X = 44
const BAND_TOP = 22
const ROW_Y = 56
const AXIS_Y = 88
const CAP = 6

const TONE: Record<Verdict, string | undefined> = {
  regressed: styles.regressed,
  improved: styles.improved,
  no_change: styles.neutral,
  inconclusive: styles.neutral,
}

/**
 * The change in pass rate with its 95% interval, against zero and the
 * equivalence margin. The verdict can be read straight off the picture:
 * interval clear of zero, inside the band, or neither.
 */
export function DeltaPlot({ delta, ci, margin, verdict, label }: DeltaPlotProps) {
  const [ref, width] = useElementWidth<HTMLDivElement>()

  const points = { delta: delta * 100, low: ci[0] * 100, high: ci[1] * 100, margin: margin * 100 }
  const { half, ticks } = symmetricScale(
    Math.max(Math.abs(points.low), Math.abs(points.high), points.margin),
    width < 560 ? 5 : 9,
  )
  const inner = Math.max(0, width - PAD_X * 2)
  const x = (value: number) => Math.round(PAD_X + ((value + half) / (2 * half)) * inner) + 0.5

  const xLow = x(points.low)
  const xHigh = x(points.high)
  const xDelta = x(points.delta)
  const xZero = x(0)

  return (
    <figure className={styles.figure}>
      <div ref={ref}>
        {width > 0 && (
          <svg className={styles.plot} height={HEIGHT} role="img" aria-label={label}>
            <rect
              className={styles.band}
              x={x(-points.margin)}
              y={BAND_TOP}
              width={x(points.margin) - x(-points.margin)}
              height={AXIS_Y - BAND_TOP}
            />
            <path
              className={styles.bandEdge}
              d={`M${x(-points.margin)} ${BAND_TOP}V${AXIS_Y}M${x(points.margin)} ${BAND_TOP}V${AXIS_Y}`}
            />
            <text className={styles.note} x={xZero} y={BAND_TOP - 7} textAnchor="middle">
              {`margin ±${formatPoints(margin, 0)}`}
            </text>

            <path className={styles.axis} d={`M${PAD_X} ${AXIS_Y + 0.5}H${width - PAD_X}`} />
            {ticks.map((tick) => (
              <g key={tick}>
                <path className={styles.axis} d={`M${x(tick)} ${AXIS_Y}v4`} />
                <text className={styles.tickLabel} x={x(tick)} y={AXIS_Y + 17} textAnchor="middle">
                  {tick === 0 ? '0' : formatSignedPoints(tick / 100, 0)}
                </text>
              </g>
            ))}
            <path className={styles.zero} d={`M${xZero} ${BAND_TOP}V${AXIS_Y + 4}`} />

            <text className={styles.note} x={PAD_X} y={HEIGHT - 3}>
              candidate worse
            </text>
            <text className={styles.note} x={width - PAD_X} y={HEIGHT - 3} textAnchor="end">
              candidate better
            </text>

            <g className={TONE[verdict]}>
              <path
                className={styles.interval}
                d={`M${xLow} ${ROW_Y}H${xHigh}M${xLow} ${ROW_Y - CAP}v${CAP * 2}M${xHigh} ${ROW_Y - CAP}v${CAP * 2}`}
                fill="none"
              />
              <path
                className={styles.estimate}
                d={`M${xDelta} ${ROW_Y - 7}l6 7l-6 7l-6-7z`}
              />
              <text className={styles.estimateLabel} x={xDelta} y={ROW_Y - 13} textAnchor="middle">
                {formatSignedPoints(delta)}
              </text>
            </g>
            <text className={styles.boundLabel} x={xLow - 7} y={ROW_Y + 4} textAnchor="end">
              {formatSignedPoints(ci[0])}
            </text>
            <text className={styles.boundLabel} x={xHigh + 7} y={ROW_Y + 4} textAnchor="start">
              {formatSignedPoints(ci[1])}
            </text>
          </svg>
        )}
      </div>
      <figcaption className={styles.caption}>
        Change in pass rate in percentage points, candidate minus baseline. The bar is the 95% paired bootstrap
        interval and the shaded band is the equivalence margin.
      </figcaption>
    </figure>
  )
}
