import { useState } from 'react'
import styles from './CommandPalette.module.css'
import { Dialog } from './Dialog'

export interface Command {
  id: string
  label: string
  /** Secondary text, shown in mono: ids, variants, models. */
  detail?: string
  run: () => void
}

function matches(command: Command, query: string): boolean {
  const haystack = `${command.label} ${command.detail ?? ''}`.toLowerCase()
  return query
    .toLowerCase()
    .split(/\s+/)
    .every((word) => haystack.includes(word))
}

function PaletteBody({ commands, onClose }: { commands: Command[]; onClose: () => void }) {
  const [query, setQuery] = useState('')
  const [position, setPosition] = useState(0)

  const visible = commands.filter((command) => matches(command, query))
  const active = Math.min(position, Math.max(0, visible.length - 1))

  function choose(command: Command | undefined) {
    if (!command) return
    onClose()
    command.run()
  }

  function onKeyDown(event: React.KeyboardEvent) {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setPosition(Math.min(active + 1, visible.length - 1))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setPosition(Math.max(active - 1, 0))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      choose(visible[active])
    }
  }

  return (
    <>
      <input
        className={styles.input}
        type="text"
        role="combobox"
        aria-expanded="true"
        aria-controls="palette-list"
        aria-activedescendant={visible[active] ? `palette-${visible[active].id}` : undefined}
        aria-label="Command"
        placeholder="Go to a run, compare, change theme or density"
        autoFocus
        spellCheck={false}
        value={query}
        onChange={(event) => {
          setQuery(event.target.value)
          setPosition(0)
        }}
        onKeyDown={onKeyDown}
      />
      {visible.length === 0 ? (
        <p className={styles.empty}>No matching command.</p>
      ) : (
        <ul className={styles.list} id="palette-list" role="listbox" aria-label="Commands">
          {visible.map((command, index) => (
            <li
              key={command.id}
              id={`palette-${command.id}`}
              className={styles.item}
              role="option"
              aria-selected={index === active}
              onMouseMove={() => setPosition(index)}
              onClick={() => choose(command)}
            >
              <span>{command.label}</span>
              {command.detail && <span className={styles.detail}>{command.detail}</span>}
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

interface CommandPaletteProps {
  open: boolean
  onClose: () => void
  commands: Command[]
}

export function CommandPalette({ open, onClose, commands }: CommandPaletteProps) {
  return (
    <Dialog open={open} onClose={onClose} label="Command palette">
      <PaletteBody commands={commands} onClose={onClose} />
    </Dialog>
  )
}
