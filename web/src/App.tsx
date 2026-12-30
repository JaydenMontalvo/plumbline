import { useEffect, useState } from 'react'
import { useRuns } from './api/resources'
import { type Command, CommandPalette } from './components/CommandPalette'
import { ShortcutSheet } from './components/ShortcutSheet'
import { EmptyState } from './components/States'
import { TopBar } from './components/TopBar'
import { useHotkeys } from './hooks/useHotkeys'
import { navigate, useLocation } from './hooks/useLocation'
import { type Preferences, usePreferences } from './hooks/usePreferences'
import { shortRunId } from './lib/format'
import { comparePair } from './lib/runs'
import {
  type AppLocation,
  calibrationHref,
  compareHref,
  decodeRunsState,
  matchRoute,
  type Route,
  runHref,
} from './lib/urlState'
import { CalibrationScreen } from './screens/CalibrationScreen'
import { CaseScreen } from './screens/CaseScreen'
import { CompareScreen } from './screens/CompareScreen'
import { RunScreen } from './screens/RunScreen'
import { RunsScreen } from './screens/RunsScreen'
import type { RunHeader } from './types'

type Overlay = 'none' | 'palette' | 'shortcuts'

function Screen({ route, location }: { route: Route; location: AppLocation }) {
  switch (route.name) {
    case 'runs':
      return <RunsScreen query={location.query} />
    case 'compare':
      return <CompareScreen query={location.query} />
    case 'run':
      return <RunScreen key={route.runId} runId={route.runId} query={location.query} />
    case 'case':
      return (
        <CaseScreen
          key={`${route.runId}/${route.caseId}`}
          runId={route.runId}
          caseId={route.caseId}
          query={location.query}
        />
      )
    case 'calibration':
      return <CalibrationScreen />
    case 'not-found':
      return (
        <div className="page">
          <EmptyState title="Page not found">
            Nothing lives at this address. <a href="#/">Back to runs</a>.
          </EmptyState>
        </div>
      )
  }
}

function compareCommand(id: string, label: string, a: RunHeader, b: RunHeader): Command {
  const { baseline, candidate } = comparePair(a, b)
  return {
    id,
    label,
    detail: `${shortRunId(baseline.id)} with ${shortRunId(candidate.id)}`,
    run: () => navigate(compareHref({ baseline: baseline.id, candidate: candidate.id, status: 'all', tag: '' })),
  }
}

function buildCommands(
  runs: RunHeader[],
  selectedIds: string[],
  preferences: Preferences,
  openShortcuts: () => void,
): Command[] {
  const commands: Command[] = [
    { id: 'runs', label: 'Go to runs', run: () => navigate('#/') },
    { id: 'calibration', label: 'Go to calibration', run: () => navigate(calibrationHref()) },
  ]

  const selected = runs.filter((run) => selectedIds.includes(run.id))
  if (selected.length === 2) {
    commands.push(compareCommand('compare-selected', 'Compare selected runs', selected[0]!, selected[1]!))
  }
  if (runs.length >= 2) {
    commands.push(compareCommand('compare-latest', 'Compare the two most recent runs', runs[0]!, runs[1]!))
  }

  commands.push(
    {
      id: 'theme',
      label: `Switch to ${preferences.theme === 'dark' ? 'light' : 'dark'} theme`,
      run: preferences.toggleTheme,
    },
    {
      id: 'density',
      label: `Switch to ${preferences.density === 'compact' ? 'comfortable' : 'compact'} density`,
      run: preferences.toggleDensity,
    },
    { id: 'shortcuts', label: 'Show keyboard shortcuts', run: openShortcuts },
    ...runs.map((run) => ({
      id: `run-${run.id}`,
      label: 'Go to run',
      detail: `${shortRunId(run.id)} ${run.suite} ${run.variant.name} ${run.variant.model}`,
      run: () => navigate(runHref(run.id)),
    })),
  )
  return commands
}

export function App() {
  const location = useLocation()
  const route = matchRoute(location.path)
  const preferences = usePreferences()
  const runs = useRuns()
  const [overlay, setOverlay] = useState<Overlay>('none')
  const close = () => setOverlay('none')

  useHotkeys({
    '?': () => setOverlay('shortcuts'),
    'mod+k': () => setOverlay((current) => (current === 'palette' ? 'none' : 'palette')),
  })

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [location.path])

  const commands =
    overlay === 'palette'
      ? buildCommands(
          runs.status === 'ready' ? runs.data : [],
          route.name === 'runs' ? decodeRunsState(location.query).selected : [],
          preferences,
          () => setOverlay('shortcuts'),
        )
      : []

  return (
    <>
      <TopBar
        section={route.name === 'calibration' ? 'calibration' : route.name === 'not-found' ? null : 'runs'}
        preferences={preferences}
        onOpenPalette={() => setOverlay('palette')}
        onOpenShortcuts={() => setOverlay('shortcuts')}
      />
      <main>
        <Screen route={route} location={location} />
      </main>
      <CommandPalette open={overlay === 'palette'} onClose={close} commands={commands} />
      <ShortcutSheet open={overlay === 'shortcuts'} onClose={close} />
    </>
  )
}
