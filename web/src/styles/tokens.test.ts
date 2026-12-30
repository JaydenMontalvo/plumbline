import { describe, expect, it } from 'vitest'
import tokens from './tokens.css?raw'

// Text must reach WCAG AA (4.5:1) on every surface it is set on, in both themes.
const MIN_CONTRAST = 4.5

const TEXT_ON_SURFACE: [text: string, surface: string][] = [
  ['--text', '--bg'],
  ['--text', '--bg-sunken'],
  ['--text', '--bg-hover'],
  ['--text', '--accent-fill'],
  ['--text-2', '--bg'],
  ['--text-2', '--bg-sunken'],
  ['--text-2', '--bg-hover'],
  ['--text-3', '--bg'],
  ['--text-3', '--bg-sunken'],
  ['--pass', '--bg'],
  ['--pass', '--bg-sunken'],
  ['--pass', '--pass-fill'],
  ['--fail', '--bg'],
  ['--fail', '--bg-sunken'],
  ['--fail', '--fail-fill'],
]

function block(selector: string): Map<string, string> {
  const start = tokens.indexOf(`${selector} {`)
  const body = tokens.slice(start, tokens.indexOf('}', start))
  return new Map([...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim()]))
}

/** Relative luminance of an opaque oklch() colour, clipped to sRGB. */
function luminance(value: string): number {
  const match = /^oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)$/.exec(value)
  if (!match) throw new Error(`Not an opaque oklch colour: ${value}`)
  const [L, C, h] = [Number(match[1]), Number(match[2]), (Number(match[3]) * Math.PI) / 180]
  const a = C * Math.cos(h)
  const b = C * Math.sin(h)

  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3

  const clip = (v: number) => Math.min(1, Math.max(0, v))
  const red = clip(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s)
  const green = clip(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s)
  const blue = clip(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number]
  return (hi + 0.05) / (lo + 0.05)
}

describe.each([
  ['light', block(':root')],
  ['dark', new Map([...block(':root'), ...block(":root[data-theme='dark']")])],
])('%s theme', (_name, theme) => {
  it.each(TEXT_ON_SURFACE)('%s on %s meets AA', (text, surface) => {
    expect(contrast(theme.get(text)!, theme.get(surface)!)).toBeGreaterThanOrEqual(MIN_CONTRAST)
  })
})
