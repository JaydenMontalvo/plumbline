export type DiffKind = 'same' | 'removed' | 'added'

export interface DiffSegment {
  kind: DiffKind
  text: string
}

/** Splits into words and the whitespace between them, so joining restores the input. */
export function tokenize(text: string): string[] {
  return text.split(/(\s+)/).filter((token) => token.length > 0)
}

function push(segments: DiffSegment[], kind: DiffKind, text: string): void {
  const last = segments[segments.length - 1]
  if (last && last.kind === kind) last.text += text
  else segments.push({ kind, text })
}

interface Block {
  same: string
  removed: string
  added: string
}

const size = (text: string) => text.trim().length
const isChange = (block: Block) => block.same === ''

/**
 * Any two sentences share whitespace and a few short words, so a rewritten
 * sentence comes out of the LCS as a run of one-word changes that is hard to
 * read. Where a match is shorter than the changes on both sides of it, give
 * it up and merge the three into one removal followed by one addition.
 */
function mergeRewrites(segments: DiffSegment[]): DiffSegment[] {
  const blocks: Block[] = []
  for (const segment of segments) {
    const last = blocks[blocks.length - 1]
    if (segment.kind === 'same') blocks.push({ same: segment.text, removed: '', added: '' })
    else if (last && isChange(last)) last[segment.kind] += segment.text
    else blocks.push({ same: '', removed: '', added: '', [segment.kind]: segment.text })
  }

  let i = 1
  while (i < blocks.length - 1) {
    const left = blocks[i - 1]!
    const middle = blocks[i]!
    const right = blocks[i + 1]!
    if (isChange(left) && isChange(right) && !isChange(middle)) {
      const removed = left.removed + middle.same + right.removed
      const added = left.added + middle.same + right.added
      const smaller =
        size(middle.same) < Math.max(size(left.removed), size(left.added)) &&
        size(middle.same) < Math.max(size(right.removed), size(right.added))
      // Two deletions (or two insertions) in a row stay separate.
      if (smaller && size(removed) > 0 && size(added) > 0) {
        blocks.splice(i - 1, 3, { same: '', removed, added })
        i = Math.max(1, i - 2)
        continue
      }
    }
    i++
  }

  const out: DiffSegment[] = []
  for (const block of blocks) {
    if (block.same) push(out, 'same', block.same)
    if (block.removed) push(out, 'removed', block.removed)
    if (block.added) push(out, 'added', block.added)
  }
  return out
}

/**
 * Word-level diff from the longest common subsequence of tokens.
 * Removed text is emitted before added text where both occur at one position.
 */
export function diffWords(before: string, after: string): DiffSegment[] {
  const a = tokenize(before)
  const b = tokenize(after)
  const width = b.length + 1

  // lcs[i * width + j] is the LCS length of a[i..] and b[j..].
  const lcs = new Uint32Array((a.length + 1) * width)
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      lcs[i * width + j] =
        a[i] === b[j]
          ? lcs[(i + 1) * width + j + 1]! + 1
          : Math.max(lcs[(i + 1) * width + j]!, lcs[i * width + j + 1]!)
    }
  }

  const segments: DiffSegment[] = []
  let i = 0
  let j = 0
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      push(segments, 'same', a[i]!)
      i++
      j++
    } else if (lcs[(i + 1) * width + j]! >= lcs[i * width + j + 1]!) {
      push(segments, 'removed', a[i]!)
      i++
    } else {
      push(segments, 'added', b[j]!)
      j++
    }
  }
  while (i < a.length) push(segments, 'removed', a[i++]!)
  while (j < b.length) push(segments, 'added', b[j++]!)

  return mergeRewrites(segments)
}

/** The segments that make up one side of a side-by-side view. */
export function sideSegments(segments: DiffSegment[], side: 'before' | 'after'): DiffSegment[] {
  const hidden: DiffKind = side === 'before' ? 'added' : 'removed'
  return segments.filter((segment) => segment.kind !== hidden)
}
