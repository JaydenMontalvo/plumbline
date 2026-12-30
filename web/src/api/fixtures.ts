import { ApiError } from './client'

const files = import.meta.glob<unknown>('../../fixtures/*.json', { import: 'default' })

function fileFor(path: string): string {
  const url = new URL(path, 'http://fixtures')
  const run = /^\/runs\/([^/]+)$/.exec(url.pathname)
  if (url.pathname === '/runs') return 'runs.json'
  if (run) return `run.${decodeURIComponent(run[1]!)}.json`
  if (url.pathname === '/compare') {
    return `compare.${url.searchParams.get('baseline')}__${url.searchParams.get('candidate')}.json`
  }
  return `${url.pathname.slice(1)}.json`
}

export async function fixtureRequest(path: string): Promise<unknown> {
  const load = files[`../../fixtures/${fileFor(path)}`]
  if (!load) throw new ApiError(404, `No fixture for ${path}`)
  return load()
}
