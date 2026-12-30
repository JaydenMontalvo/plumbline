import { shortHash } from '../lib/format'
import type { GitInfo } from '../types'

/** Short commit hash. A trailing asterisk marks a run made from a dirty working tree. */
export function CommitRef({ git }: { git: GitInfo | null }) {
  if (!git) return <span className="quiet">n/a</span>
  return (
    <span className="mono" title={git.dirty ? `${git.commit} with uncommitted changes` : git.commit}>
      {shortHash(git.commit)}
      {git.dirty && (
        <>
          <span aria-hidden="true">*</span>
          <span className="sr-only"> (uncommitted changes)</span>
        </>
      )}
    </span>
  )
}
