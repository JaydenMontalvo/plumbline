import { describe, expect, it } from 'vitest'
import { type DiffSegment, diffWords, sideSegments, tokenize } from './diff'

const join = (segments: DiffSegment[], kinds: DiffSegment['kind'][]) =>
  segments
    .filter((segment) => kinds.includes(segment.kind))
    .map((segment) => segment.text)
    .join('')

describe('tokenize', () => {
  it('keeps whitespace so the input can be rebuilt', () => {
    const text = 'category: refund\npriority:  high'
    expect(tokenize(text).join('')).toBe(text)
    expect(tokenize(text)).toEqual(['category:', ' ', 'refund', '\n', 'priority:', '  ', 'high'])
  })

  it('returns nothing for an empty string', () => {
    expect(tokenize('')).toEqual([])
  })
})

describe('diffWords', () => {
  it('returns one unchanged segment for identical text', () => {
    expect(diffWords('a b c', 'a b c')).toEqual([{ kind: 'same', text: 'a b c' }])
  })

  it('marks a replaced word as removed then added', () => {
    expect(diffWords('priority: high', 'priority: low')).toEqual([
      { kind: 'same', text: 'priority: ' },
      { kind: 'removed', text: 'high' },
      { kind: 'added', text: 'low' },
    ])
  })

  it('handles insertion at the start and deletion at the end', () => {
    expect(diffWords('refund issued today', 'Sorry, refund issued')).toEqual([
      { kind: 'added', text: 'Sorry, ' },
      { kind: 'same', text: 'refund issued' },
      { kind: 'removed', text: ' today' },
    ])
  })

  it('handles empty sides', () => {
    expect(diffWords('', 'new text')).toEqual([{ kind: 'added', text: 'new text' }])
    expect(diffWords('old text', '')).toEqual([{ kind: 'removed', text: 'old text' }])
    expect(diffWords('', '')).toEqual([])
  })

  it('always reconstructs both inputs', () => {
    const before = 'Thanks for getting in touch. I have refunded the express shipping fee.\nIt should arrive in 5 days.'
    const after = 'I have refunded the full order amount.\nIt should arrive in 5 business days. Anything else?'
    const segments = diffWords(before, after)
    expect(join(segments, ['same', 'removed'])).toBe(before)
    expect(join(segments, ['same', 'added'])).toBe(after)
  })

  it('merges a rewritten stretch into one removal and one addition', () => {
    expect(diffWords('reply: Claro. La compra se hizo', 'reply: Sure. The purchase was made')).toEqual([
      { kind: 'same', text: 'reply: ' },
      { kind: 'removed', text: 'Claro. La compra se hizo' },
      { kind: 'added', text: 'Sure. The purchase was made' },
    ])
  })

  it('gives up short matches inside a rewrite', () => {
    const before = 'reply: Because the stove was delivered 45 days ago, we cannot refund it. Please reply to confirm.'
    const after = 'reply: We are sorry the camp stove is not what you need. We will check the window. Just reply to this message with any questions.'
    const segments = diffWords(before, after)
    expect(segments.map((s) => s.kind)).toEqual(['same', 'removed', 'added'])
    expect(segments[0]!.text).toBe('reply: ')
  })

  it('keeps a match that is as long as the changes around it', () => {
    expect(diffWords('The big cat sat', 'The small cat ran').map((s) => s.kind)).toEqual([
      'same',
      'removed',
      'added',
      'same',
      'removed',
      'added',
    ])
  })

  it('keeps separate deletions separate', () => {
    expect(diffWords('a b c d e', 'a c e')).toEqual([
      { kind: 'same', text: 'a ' },
      { kind: 'removed', text: 'b ' },
      { kind: 'same', text: 'c ' },
      { kind: 'removed', text: 'd ' },
      { kind: 'same', text: 'e' },
    ])
  })

  it('finds the longest common subsequence, not a greedy match', () => {
    const segments = diffWords('a b c a b', 'c a b')
    expect(join(segments, ['same'])).toBe('c a b')
  })
})

describe('sideSegments', () => {
  it('drops the other side of each change', () => {
    const segments = diffWords('keep old', 'keep new')
    expect(sideSegments(segments, 'before').map((s) => s.kind)).toEqual(['same', 'removed'])
    expect(sideSegments(segments, 'after').map((s) => s.kind)).toEqual(['same', 'added'])
  })
})
