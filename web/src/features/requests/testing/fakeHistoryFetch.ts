import type { Engine } from '../api/engine/engine'

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

function errorResponse(status: number, code: string, message: string): Response {
  return json(status, { error: { code, message } })
}

// A fetch that answers like history, using the in-memory engine for the behavior.
// It is test-only, and it lets HttpClient run against realistic status codes and bodies.
export function fakeHistoryFetch(engine: Engine): typeof fetch {
  return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const { pathname } = new URL(String(input))
    const method = init?.method ?? 'GET'

    if (method === 'GET' && pathname === '/requests') return json(200, engine.list())

    return errorResponse(404, 'not_found', 'Not found.')
  }
}
