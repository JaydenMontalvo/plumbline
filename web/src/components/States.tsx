import type { ReactNode } from 'react'
import { ApiError } from '../api/client'
import { retryFailed } from '../api/resources'
import styles from './States.module.css'

interface EmptyStateProps {
  title: string
  children: ReactNode
  /** Shell commands that fix the empty state, in order, shown ready to copy. */
  commands?: string[]
}

export function EmptyState({ title, children, commands = [] }: EmptyStateProps) {
  return (
    <div className={styles.state}>
      <h2 className={styles.title}>{title}</h2>
      <p className={styles.body}>{children}</p>
      {commands.map((command) => (
        <code key={command} className={styles.command}>
          {command}
        </code>
      ))}
    </div>
  )
}

export function ErrorState({ error, missing }: { error: ApiError; missing?: string }) {
  if (error.status === 404 && missing) {
    return (
      <div className={styles.state} role="alert">
        <h2 className={styles.title}>Not found</h2>
        <p className={styles.body}>{missing}</p>
        <div className={styles.actions}>
          <a className="btn" href="#/">
            Back to runs
          </a>
        </div>
      </div>
    )
  }

  // A dev proxy in front of a stopped server answers with a gateway error.
  const unreachable = error.status === null || [502, 503, 504].includes(error.status)
  return (
    <div className={styles.state} role="alert">
      <h2 className={styles.title}>{unreachable ? 'The plumbline API is not reachable' : 'The plumbline API returned an error'}</h2>
      <p className={styles.body}>
        The viewer reads runs from the local plumbline server. Make sure it is running in your project folder, then
        retry.
      </p>
      <code className={styles.command}>plumb view</code>
      <p className={styles.detail}>
        {error.status === null ? '' : `HTTP ${error.status}: `}
        {error.message}
      </p>
      <div className={styles.actions}>
        <button type="button" className="btn" onClick={retryFailed}>
          Retry
        </button>
      </div>
    </div>
  )
}

/** A placeholder bar sized like the text it stands in for. */
export function Bone({ width }: { width: number | string }) {
  return <span className={styles.bone} style={{ width }} aria-hidden="true" />
}

export interface SkeletonColumn {
  label: string
  numeric?: boolean
  /** Placeholder width in px. */
  width: number
}

/** Table rows of placeholder bars under the real headers, so nothing shifts on load. */
export function TableSkeleton({ columns, rows = 8 }: { columns: SkeletonColumn[]; rows?: number }) {
  return (
    <table className="data-table" aria-busy="true">
      <thead>
        <tr>
          {columns.map((column, index) => (
            <th key={index} scope="col" className={column.numeric ? 'num' : undefined}>
              {column.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {Array.from({ length: rows }, (_, row) => (
          <tr key={row}>
            {columns.map((column, index) => (
              <td key={index} className={column.numeric ? 'num' : undefined}>
                <Bone width={Math.round(column.width * (0.7 + ((row * 7 + index * 3) % 4) * 0.1))} />
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}
