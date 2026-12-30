import { useMemo } from 'react'
import { type DiffSegment, diffWords, sideSegments } from '../lib/diff'
import type { DiffView } from '../lib/urlState'
import styles from './WordDiff.module.css'

function Segments({ segments }: { segments: DiffSegment[] }) {
  return (
    <pre className={styles.text}>
      {segments.map((segment, index) => {
        if (segment.kind === 'removed') {
          return (
            <del key={index} className={styles.removed}>
              {segment.text}
            </del>
          )
        }
        if (segment.kind === 'added') {
          return (
            <ins key={index} className={styles.added}>
              {segment.text}
            </ins>
          )
        }
        return <span key={index}>{segment.text}</span>
      })}
    </pre>
  )
}

interface WordDiffProps {
  before: string
  after: string
  view: DiffView
}

/** Word-level diff of two model outputs, inline or side by side. */
export function WordDiff({ before, after, view }: WordDiffProps) {
  const segments = useMemo(() => diffWords(before, after), [before, after])

  if (before === after) {
    return (
      <>
        <p className={styles.legend}>The two outputs are identical.</p>
        <Segments segments={segments} />
      </>
    )
  }

  if (view === 'split') {
    return (
      <div className={styles.split}>
        <div className={styles.side}>
          <h3 className={styles.sideLabel}>Baseline</h3>
          <Segments segments={sideSegments(segments, 'before')} />
        </div>
        <div className={styles.side}>
          <h3 className={styles.sideLabel}>Candidate</h3>
          <Segments segments={sideSegments(segments, 'after')} />
        </div>
      </div>
    )
  }

  return (
    <>
      <p className={styles.legend}>
        <span>
          <del className={styles.removed}>struck</del> only in baseline
        </span>
        <span>
          <ins className={styles.added}>marked</ins> only in candidate
        </span>
      </p>
      <Segments segments={segments} />
    </>
  )
}
