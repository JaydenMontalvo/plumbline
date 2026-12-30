# plumbline viewer

A read-only web viewer for plumbline runs, comparisons and judge calibration.
It displays what the local JSON API returns (`docs/api.md`,
`docs/run-format.md`). All statistics are computed by the Python side; nothing
is recomputed here.

Vite, React 18 and strict TypeScript. No CSS framework, component kit or chart
library: the styles are plain CSS with custom properties and the charts are
inline SVG. Fonts are bundled, so the built viewer makes no network calls
other than to `/api`.

## Running it

Requires Node 20.19 or newer.

```sh
npm install

npm run dev            # http://localhost:5173, proxies /api to http://127.0.0.1:8347 (plumb view)
npm run dev:fixtures   # same UI served from web/fixtures, no backend needed

npm run build          # type-check, then build into ../src/plumbline/viewer_dist
npm run lint
npm test
```

`npm run dev:fixtures` runs Vite in `fixtures` mode, which turns on
`VITE_FIXTURES=1`. Setting that variable yourself has the same effect. The fixture loader is not part of a normal build.

The data in `fixtures/` is synthetic and generated from a fixed seed. To
change it, edit `scripts/cases.mjs` or `scripts/generate-fixtures.mjs` and run
`npm run fixtures`. The script checks that the four runs still produce one
comparison of each verdict.

## Layout

```
src/
  types.ts       the data contract, typed from the docs
  api/           fetch client, fixture loader, cached resource hooks
  lib/           pure logic with unit tests: formatting, URL state, word diff,
                 verdict sentence, Markdown summary, axis scale
  hooks/         hash location, hotkeys, row cursor, theme and density
  components/    small shared pieces: interval bar, delta plot, trial strip, ...
  screens/       Runs, Compare, Run, Case, Calibration
  styles/        tokens.css (design tokens) and base.css (reset, tables, controls)
fixtures/        synthetic API responses for fixture mode
scripts/         the fixture generator
```

## Design decisions

**Outcome colours are blue and orange, never green and red.** Pass and
improvement share one blue hue, fail and regression one orange-vermilion hue,
which stay apart under the common forms of colour blindness. Colour is never
the only signal: a pass is a check mark and the word, a fail a cross and the
word, a regression a down triangle and a signed number, a harness error a grey
exclamation mark. A flaky case (its trials disagree) is a neutral tilde, not a
fail. Trial strips use different shapes (solid, crossed, dashed)
so they read in greyscale. Unchanged values get no colour at all, and a metric
delta is only coloured when its interval excludes zero. One muted teal accent
is reserved for selection and focus. `src/styles/tokens.test.ts` checks that
every text colour reaches 4.5:1 on every surface it is used on, in both
themes.

**One verdict sentence everywhere.** `src/lib/verdict.ts` produces the same
string the CLI prints, with plain ASCII signs and the signed interval of
candidate minus baseline, and the Markdown copy opens with it. Tables and the
plot use a typographic minus.

**Every view is a URL.** Selected runs, filters, sort order, the open case,
the chosen trial on each side and the diff layout all live in the hash, for
example `#/compare?baseline=..&candidate=..&status=regressed`. The codecs are
in `src/lib/urlState.ts`; defaults are left out so links stay short. Filter
changes replace the history entry and navigation pushes one, so Back behaves.
Hash routing is used because the build has `base: './'` and must work from
whatever path the Python server mounts it on. Theme and density are personal
preferences, not view state, so they go to `localStorage`.

**Keyboard first.** `j` and `k` move a row cursor in every table, `Enter`
opens the row, `x` selects a run, `c` compares the two selected runs, `/`
focuses the filter, `[` and `]` step through failing (or, inside a comparison,
regressed) cases, `Esc` goes up one level, `?` lists the shortcuts and
`Cmd/Ctrl+K` opens a command palette. Shortcuts stand down while a field has
focus or a dialog is open. Tables are real `<table>` elements with scoped
headers and `aria-sort`, dialogs use the native `<dialog>` element, and every
control is reachable with Tab and shows a focus ring.

**Numbers are for comparing.** Ids, hashes, model names, model output and all
numbers are set in IBM Plex Mono with tabular figures, right-aligned in
columns. The interval bar in the runs table uses a fixed 0 to 1 scale so rows
can be compared by eye. The delta plot on the compare screen draws the
interval against zero and the equivalence margin, so the verdict can be read
off the picture: clear of zero, inside the band, or neither.
