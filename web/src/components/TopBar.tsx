import type { Preferences } from '../hooks/usePreferences'
import { MOD_KEY } from '../lib/platform'
import { calibrationHref } from '../lib/urlState'
import styles from './TopBar.module.css'

function PlumbBob() {
  return (
    <svg className={styles.mark} width="12" height="18" viewBox="0 0 12 18" aria-hidden="true" focusable="false">
      <path d="M6 0v7" stroke="currentColor" strokeWidth="1" />
      <path d="M2.5 7h7L6 17z" fill="currentColor" />
    </svg>
  )
}

function ThemeIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" focusable="false">
      <circle cx="7" cy="7" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.2" />
      <path d="M7 1.5a5.5 5.5 0 010 11z" fill="currentColor" />
    </svg>
  )
}

function DensityIcon({ compact }: { compact: boolean }) {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" focusable="false">
      <path
        d={compact ? 'M2 3.5h10M2 5.8h10M2 8.1h10M2 10.4h10' : 'M2 3.5h10M2 7h10M2 10.5h10'}
        stroke="currentColor"
        strokeWidth="1.2"
      />
    </svg>
  )
}

interface TopBarProps {
  section: 'runs' | 'calibration' | null
  preferences: Preferences
  onOpenPalette: () => void
  onOpenShortcuts: () => void
}

export function TopBar({ section, preferences, onOpenPalette, onOpenShortcuts }: TopBarProps) {
  const { theme, density, toggleTheme, toggleDensity } = preferences
  const nextTheme = theme === 'dark' ? 'light' : 'dark'
  const nextDensity = density === 'compact' ? 'comfortable' : 'compact'

  return (
    <header className={styles.bar}>
      <a className={styles.wordmark} href="#/">
        <PlumbBob />
        plumbline
      </a>
      <nav className={styles.nav} aria-label="Main">
        <a className={styles.link} href="#/" aria-current={section === 'runs' ? 'page' : undefined}>
          Runs
        </a>
        <a
          className={styles.link}
          href={calibrationHref()}
          aria-current={section === 'calibration' ? 'page' : undefined}
        >
          Calibration
        </a>
      </nav>
      <span className={styles.spacer} />
      {import.meta.env.VITE_FIXTURES === '1' && <span className={styles.fixtures}>synthetic fixture data</span>}
      <div className={styles.tools}>
        <button type="button" className={styles.palette} onClick={onOpenPalette}>
          Commands
          <span>
            <kbd>{MOD_KEY}</kbd> <kbd>K</kbd>
          </span>
        </button>
        <button
          type="button"
          className="btn btn-icon"
          onClick={toggleDensity}
          aria-label={`Switch to ${nextDensity} density`}
          title={`Switch to ${nextDensity} density`}
        >
          <DensityIcon compact={density === 'compact'} />
        </button>
        <button
          type="button"
          className="btn btn-icon"
          onClick={toggleTheme}
          aria-label={`Switch to ${nextTheme} theme`}
          title={`Switch to ${nextTheme} theme`}
        >
          <ThemeIcon />
        </button>
        <button
          type="button"
          className="btn btn-icon"
          onClick={onOpenShortcuts}
          aria-label="Keyboard shortcuts"
          title="Keyboard shortcuts"
        >
          ?
        </button>
      </div>
    </header>
  )
}
