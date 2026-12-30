import { useEffect, useRef } from 'react'

export type HotkeyMap = Record<string, (event: KeyboardEvent) => void>

function keyName(event: KeyboardEvent): string | null {
  if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === 'k') return 'mod+k'
  if (event.metaKey || event.ctrlKey || event.altKey) return null
  return event.key
}

function isTextEntry(target: EventTarget | null): boolean {
  return target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement
}

function isControl(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && target.closest('a, button, input, select, textarea, summary') !== null
}

/**
 * Page-level keyboard shortcuts. Keys are KeyboardEvent.key values, plus
 * "mod+k" for Cmd/Ctrl+K. Shortcuts stand down while the user types in a
 * field or a dialog is open, and Enter is left to focused links and buttons.
 */
export function useHotkeys(bindings: HotkeyMap): void {
  const latest = useRef(bindings)
  useEffect(() => {
    latest.current = bindings
  })

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const key = keyName(event)
      if (key === null || event.defaultPrevented) return
      const handler = latest.current[key]
      if (!handler) return

      if (key !== 'mod+k') {
        if (document.querySelector('dialog[open]')) return
        if (isTextEntry(event.target)) {
          if (key === 'Escape') (event.target as HTMLElement).blur()
          return
        }
        if (key === 'Enter' && isControl(event.target)) return
      }

      event.preventDefault()
      handler(event)
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])
}
