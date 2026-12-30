import type { SortDirection } from '../lib/urlState'
import styles from './SortHeader.module.css'

interface SortHeaderProps<K extends string> {
  label: string
  sortKey: K
  current: K
  dir: SortDirection
  onSort: (key: K) => void
  numeric?: boolean
  className?: string
  /** Explains the column on hover. */
  title?: string
}

/** A column header that sorts its table. Carries aria-sort for assistive tech. */
export function SortHeader<K extends string>({
  label,
  sortKey,
  current,
  dir,
  onSort,
  numeric = false,
  className,
  title,
}: SortHeaderProps<K>) {
  const active = current === sortKey
  const classes = [numeric ? 'num' : '', className ?? ''].join(' ').trim()
  return (
    <th
      scope="col"
      className={classes || undefined}
      aria-sort={active ? (dir === 'asc' ? 'ascending' : 'descending') : 'none'}
    >
      <button type="button" className={styles.button} data-active={active} data-numeric={numeric} title={title} onClick={() => onSort(sortKey)}>
        {label}
        <svg className={styles.caret} data-dir={active ? dir : 'desc'} width="8" height="8" viewBox="0 0 8 8" aria-hidden="true">
          <path d="M1 2.5l3 3.5 3-3.5z" fill="currentColor" />
        </svg>
      </button>
    </th>
  )
}
