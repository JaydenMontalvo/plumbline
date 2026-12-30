import { describe, expect, it } from 'vitest'
import { flaggedNeighbours } from './runs'

describe('flaggedNeighbours', () => {
  const order = ['a', 'b', 'c', 'd', 'e']
  const flagged = new Set(['a', 'c', 'e'])

  it('finds the nearest flagged case on each side', () => {
    expect(flaggedNeighbours(order, flagged, 'c')).toEqual({ previous: 'a', next: 'e' })
  })

  it('works from a case that is not flagged', () => {
    expect(flaggedNeighbours(order, flagged, 'd')).toEqual({ previous: 'c', next: 'e' })
  })

  it('stops at the ends', () => {
    expect(flaggedNeighbours(order, flagged, 'a')).toEqual({ previous: null, next: 'c' })
    expect(flaggedNeighbours(order, flagged, 'e')).toEqual({ previous: 'c', next: null })
  })

  it('returns nothing for an unknown case', () => {
    expect(flaggedNeighbours(order, flagged, 'zz')).toEqual({ previous: null, next: null })
  })
})
