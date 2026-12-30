import { type ReactNode, useEffect, useRef } from 'react'
import styles from './Dialog.module.css'

interface DialogProps {
  open: boolean
  onClose: () => void
  label: string
  children: ReactNode
}

/** A modal on the native dialog element, which provides the focus trap and Esc. */
export function Dialog({ open, onClose, label, children }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])

  return (
    <dialog
      ref={ref}
      className={styles.dialog}
      aria-label={label}
      onClose={() => {
        // Closing from the effect above also fires this event; only report closes the user made.
        if (open) onClose()
      }}
      onClick={(event) => {
        // The dialog element itself is only hit when the backdrop is clicked.
        if (event.target === ref.current) onClose()
      }}
    >
      {open && <div className={styles.body}>{children}</div>}
    </dialog>
  )
}
