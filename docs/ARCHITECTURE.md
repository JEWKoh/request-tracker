## Architecture

Four processes. Each has its own port, its own dependencies and its own data, and none imports code from another.

```
                     web (Next.js static build, :3000)
           REST     /         ^          \   REST
   read + write    /          | WebSocket \   run status, health
                  v           |            v
         history :3001 --> realtime :3002   workflow :8000
           |      POST /publish                ^   |
           |                                   |   |
           +-------- POST /events -------------+   |
           ^                                       |
           +---------- PATCH /requests/:id --------+
```

| Package | What it is | Port |
|---|---|---|
| `services/history` | Node, Express and TypeScript. Stores every change as an event in an append-only file, and works out current state from those events. Owns undo. After saving an event it sends it to `realtime`, and sends each new request to `workflow` through an outbox, a queue of new requests that `workflow` has not accepted yet, which `history` sends in order and retries until `workflow` accepts each one. An event that `workflow` rejects with a 4xx status 5 times in a row is parked until `history` restarts. | 3001 |
| `services/realtime` | Node, TypeScript and `ws`. Receives each saved event from `history` and pushes it to open browsers over a WebSocket. Stores nothing. | 3002 |
| `services/workflow` | Python, FastAPI and Uvicorn. Receives each new request's event, and asks `history` to assign a high priority request to `on-call`. Stores its runs in SQLite. | 8000 |
| `web` | Next.js (App Router, static export), React and TypeScript. A single page that talks to the three services, or to a simulated `history` and `workflow` in demo mode. `npm run dev` serves it on 3000. | 3000 |

Only `history` changes request state. If `realtime` or `workflow` is down, saving in `history` still works.

## Zero trust model

No caller is trusted because of where it is. Running on localhost, being one of these services or sending the right `Origin` header grants nothing. Each receiver checks for itself.

| Endpoint | Allowed caller | How it is checked |
|---|---|---|
| `history` reads and user writes | Browser | Validation, an allowlist of actors (`Alice`, `Bob`), a rate limit of 60 writes per minute per IP |
| `history` `PATCH /requests/:id` as `workflow` | `workflow` only | `WORKFLOW_TO_HISTORY_TOKEN` |
| `realtime` `POST /publish` | `history` only | `HISTORY_TO_REALTIME_TOKEN` |
| `workflow` `POST /events` | `history` only | `HISTORY_TO_WORKFLOW_TOKEN` |
| `realtime` `/ws` | Browser | `Origin` check against `WEB_ORIGIN`. Receive only: messages from clients are dropped |
| `workflow` `GET /runs` | Browser | Read only, no token |
| `GET /health` on `history`, `realtime` and `workflow` | Anyone | Returns only `{ "status": "ok" }` |

- **One token per direction.** There are three tokens, and a token for one link is useless on any other. A service holds only the tokens it needs.
- **Least privilege.** With the `workflow` token the only allowed write is setting the assignee to `on-call` on a request that is currently high priority and unassigned. Any other field gets 403. If the request is no longer high priority or is already assigned, `history` answers 409 and `workflow` treats that as done.
- **The server decides the actor for services.** Events written with the `workflow` token are recorded as `workflow`. A browser can send only `Alice` or `Bob`.
- **Validation on receipt.** Every service validates every request body, and `web` validates API responses, WebSocket messages and `localStorage` before it uses them. `history` also checks each line of its event log when it starts.
- **Fail closed.** A service refuses to start if a required setting is missing or invalid, including a `WEB_ORIGIN` that is not an `http` or `https` origin. Tokens are compared in constant time, a missing or wrong token gets 401, and there is no bypass flag.
- **Tokens live in environment variables.** They are not in Git, in logs, in error messages or in any `NEXT_PUBLIC_` variable. The browser never holds one. The tests generate their own tokens for each run.
- **No service follows redirects** when it calls another service, so a token cannot be sent to another address. A redirect makes the call fail.
