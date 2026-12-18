import type { Engine, Outcome } from '../api/engine/engine'

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

function errorResponse(status: number, code: string, message: string): Response {
  return json(status, { error: { code, message } })
}

function fromOutcome<T>(outcome: Outcome<T>, successStatus: number): Response {
  if (outcome.ok) return json(successStatus, outcome.value)
  const { status, code, message } = outcome.error
  return errorResponse(status, code, message)
}

// Malformed JSON becomes undefined, which the engine rejects as invalid.
function parseBody(init?: RequestInit): unknown {
  try {
    return JSON.parse(String(init?.body ?? ''))
  } catch {
    return undefined
  }
}

// A fetch that answers like history, using the in-memory engine for the behavior.
// It is test-only, and it lets HttpClient run against realistic status codes and bodies.
export function fakeHistoryFetch(engine: Engine): typeof fetch {
  return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const { pathname } = new URL(String(input))
    const method = init?.method ?? 'GET'

    if (method === 'GET' && pathname === '/requests') return json(200, engine.list())
    if (method === 'POST' && pathname === '/requests') return fromOutcome(engine.create(parseBody(init)), 201)

    const eventsPath = /^\/requests\/([^/]+)\/events$/.exec(pathname)
    if (method === 'GET' && eventsPath) return fromOutcome(engine.listEvents(decodeURIComponent(eventsPath[1])), 200)

    const undoPath = /^\/requests\/([^/]+)\/undo$/.exec(pathname)
    if (method === 'POST' && undoPath) return fromOutcome(engine.undo(decodeURIComponent(undoPath[1]), parseBody(init)), 200)

    const requestPath = /^\/requests\/([^/]+)$/.exec(pathname)
    if (method === 'PATCH' && requestPath) {
      return fromOutcome(engine.update(decodeURIComponent(requestPath[1]), parseBody(init)), 200)
    }

    return errorResponse(404, 'not_found', 'Not found.')
  }
}
