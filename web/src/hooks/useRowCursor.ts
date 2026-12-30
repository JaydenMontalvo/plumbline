import { type RefObject, useEffect, useRef, useState } from 'react'
import { useHotkeys } from './useHotkeys'

interface RowCursorOptions {
  count: number
  onOpen: (index: number) => void
  onToggle?: (index: number) => void
}

interface RowCursor {
  cursor: number
  setCursor: (index: number) => void
  bodyRef: RefObject<HTMLTableSectionElement>
}

/**
 * Keyboard cursor over table rows: j and k move it, Enter opens the row and
 * x toggles its selection. The cursor row is marked with data-cursor.
 */
export function useRowCursor({ count, onOpen, onToggle }: RowCursorOptions): RowCursor {
  const [position, setCursor] = useState(0)
  const cursor = Math.min(position, Math.max(0, count - 1))
  const bodyRef = useRef<HTMLTableSectionElement>(null)
  const movedByKey = useRef(false)

  function move(step: number) {
    movedByKey.current = true
    setCursor(Math.min(Math.max(cursor + step, 0), Math.max(0, count - 1)))
  }

  useHotkeys({
    j: () => move(1),
    k: () => move(-1),
    ArrowDown: () => move(1),
    ArrowUp: () => move(-1),
    Enter: () => {
      if (count > 0) onOpen(cursor)
    },
    x: () => {
      if (count > 0) onToggle?.(cursor)
    },
  })

  useEffect(() => {
    if (!movedByKey.current) return
    movedByKey.current = false
    bodyRef.current?.querySelector('tr[data-cursor="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [cursor])

  return { cursor, setCursor, bodyRef }
}
