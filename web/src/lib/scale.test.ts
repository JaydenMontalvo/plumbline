import { describe, expect, it } from 'vitest'
import { symmetricScale } from './scale'

describe('symmetricScale', () => {
  it('covers the extent with round, zero-centred ticks', () => {
    const scale = symmetricScale(25.5)
    expect(scale.half).toBeGreaterThanOrEqual(25.5)
    expect(scale.ticks).toContain(0)
    expect(scale.ticks[0]).toBe(-scale.half)
    expect(scale.ticks.at(-1)).toBe(scale.half)
  })

  it('respects the tick budget', () => {
    for (const extent of [0.4, 3, 8, 27.5, 61, 100]) {
      expect(symmetricScale(extent, 9).ticks.length).toBeLessThanOrEqual(9)
      expect(symmetricScale(extent, 5).ticks.length).toBeLessThanOrEqual(5)
    }
  })

  it('keeps a usable axis when the extent is tiny', () => {
    expect(symmetricScale(0).half).toBeGreaterThanOrEqual(1)
  })
})
