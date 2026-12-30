/** A failed API call. `status` is null when the server could not be reached. */
export class ApiError extends Error {
  readonly status: number | null

  constructor(status: number | null, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

async function fetchJson(path: string): Promise<unknown> {
  let response: Response
  try {
    // Relative to the page so the viewer works from whatever path serves it.
    response = await fetch(`api${path}`, { headers: { Accept: 'application/json' } })
  } catch {
    throw new ApiError(null, 'The plumbline API could not be reached.')
  }

  let body: unknown
  try {
    body = await response.json()
  } catch {
    throw new ApiError(response.ok ? null : response.status, 'The response was not JSON.')
  }

  if (!response.ok) {
    const detail =
      typeof body === 'object' && body !== null && 'error' in body ? String(body.error) : response.statusText
    throw new ApiError(response.status, detail)
  }
  return body
}

/** GET an API path such as "/runs". Served from web/fixtures in fixture mode. */
export async function request(path: string): Promise<unknown> {
  if (import.meta.env.VITE_FIXTURES === '1') {
    const { fixtureRequest } = await import('./fixtures')
    return fixtureRequest(path)
  }
  return fetchJson(path)
}
