import type { ReactElement } from 'react'

export type GlyphKind = 'pass' | 'fail' | 'flaky' | 'error' | 'up' | 'down'

const PATHS: Record<GlyphKind, ReactElement> = {
  pass: <path d="M2.2 6.4l2.6 2.6 5-5.8" fill="none" stroke="currentColor" strokeWidth="1.6" />,
  fail: <path d="M2.8 2.8l6.4 6.4M9.2 2.8l-6.4 6.4" fill="none" stroke="currentColor" strokeWidth="1.6" />,
  flaky: <path d="M1.8 7.2c1.4-3 2.8-3 4.2-1.2s2.8 1.8 4.2-1.2" fill="none" stroke="currentColor" strokeWidth="1.6" />,
  error: (
    <>
      <path d="M6 2v5" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <circle cx="6" cy="9.6" r="1" fill="currentColor" />
    </>
  ),
  up: <path d="M6 2.2l4.2 7.4H1.8z" fill="currentColor" />,
  down: <path d="M6 9.8l4.2-7.4H1.8z" fill="currentColor" />,
}

/** A 12px outcome mark. Decorative: always pair it with a word or a signed number. */
export function Glyph({ kind }: { kind: GlyphKind }) {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" focusable="false">
      {PATHS[kind]}
    </svg>
  )
}
