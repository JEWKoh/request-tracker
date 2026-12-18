# Design: Part 2 Realtime

Derived from the approved `requirements.md` and `SPEC.md`. If this document and `SPEC.md` disagree, `SPEC.md` wins. Requirement references are written `R<n>.<criterion>`, for example R3.12.

## 1. Scope

### In scope
- The `realtime` service: `GET /health`, `POST /publish` with the service token, and `WS /ws` with the origin check, receive only (R1-R5, R7).
- `history` publishing each persisted event to `realtime`, without waiting for it, and refusing to start without `REALTIME_URL` and `HISTORY_TO_REALTIME_TOKEN` (R6).
- `web` applying live events through one code path, refetching on gaps and reconnects, reconnecting with backoff, and announcing applied events politely (R8-R10).
- Demo mode: tab sync over `BroadcastChannel`, and `DemoClient` no longer overwriting other tabs' saved changes (R11).
- README changes for the two new `history` variables and for starting `realtime` (R6.12). Tests, coverage and `npm audit` (R12).

### Not in scope
- `workflow`, the workflow token path on `PATCH`, 403, the outbox and run status (Part 3).
- `npm run dev` for all processes, the status bar, integration tests across services and Playwright (Part 4).
- Replay or storage of events in `realtime`. Delivery is best effort (R2.5).
- Rate limiting on `realtime`. `SPEC.md` section 7 marks it n/a for `realtime` (section 2.3).

## 2. Technical design

### 2.1 Overview

```
 Browser window A                          Browser window B
 +---------------------------+             +---------------------------+
 | web                       |             | web                       |
 | hooks --> HttpClient -----+--REST--+    | useLiveEvents <-----------+--+
 |                           |        |    |   handleLiveMessage       |  |
 +---------------------------+        |    |   (zod, seq rules)        |  |
                                      v    +---------------------------+  |
                         history :3001                                    |
                         append to JSONL                                  |
                         then publish (not awaited)                       |
                                      |                                   |
                  POST /publish       |  Authorization: Bearer            |
                  HISTORY_TO_REALTIME_TOKEN                               |
                                      v                                   |
                         realtime :3002  -- WS /ws (Origin = WEB_ORIGIN) -+
                         token > size > zod > broadcast
```

Demo mode has no services. `DemoClient` saves to `localStorage` and posts each saved event on a `BroadcastChannel`. Other tabs feed the message into the same `handleLiveMessage` path that WebSocket messages use.

### 2.2 Repository layout (created only as tasks need it)

```
package.json                      # workspaces add services/realtime
services/realtime/
  package.json                    # dev: tsx --env-file=.env src/server.ts
  tsconfig.json                   # strict: true
  vitest.config.ts
  .env.example                    # WEB_ORIGIN, HISTORY_TO_REALTIME_TOKEN (placeholders)
  src/
    server.ts                     # loads config, listens on 127.0.0.1:3002
    config/loadConfig.ts
    config/logger.ts
    domain/eventSchema.ts         # realtime's own copy of the Event contract
    services/Broadcaster.ts       # the set of open clients
    routes/createRealtimeServer.ts# HTTP routes and the WebSocket upgrade
    routes/auth.ts                # Bearer parsing, constant-time compare
    routes/readBody.ts            # 10 KB limit
    routes/apiError.ts
  tests/
services/history/src/
  config/loadConfig.ts            # + REALTIME_URL, HISTORY_TO_REALTIME_TOKEN
  services/EventPublisher.ts      # interface
  services/HttpEventPublisher.ts  # fetch to realtime, never throws
web/src/features/realtime/
  index.ts
  api/LiveEventSource.ts          # interface
  api/WebSocketSource.ts
  api/BroadcastChannelSource.ts
  api/createLiveEventSource.ts
  api/LiveEventSourceProvider.tsx
  lib/handleLiveMessage.ts        # the one code path: parse, zod, seq rules
  lib/applyEvent.ts               # applies one event to the cached list
  lib/backoff.ts
  lib/announcement.ts
  hooks/useLiveEvents.ts
  components/LiveUpdates.tsx      # the aria-live region
web/src/features/requests/api/
  DemoClient.ts                   # re-reads storage, posts on the channel
  createDemoChannel.ts
```

`HttpEventPublisher` goes in `services/` because `SPEC.md` section 10 has no folder for outbound clients, and `repositories/` is for storage only.

### 2.3 realtime service

**Server.** A plain `node:http` server with a `ws` `WebSocketServer` in `noServer` mode. Express is not used: `realtime` has two HTTP routes, and `SPEC.md` section 15 lists only `ws` for it. `createRealtimeServer({ webOrigin, token, logger, broadcaster? })` returns the `http.Server`, so tests start it on port 0. `server.ts` calls `loadConfig(process.env)`, then listens on `127.0.0.1:3002`. If config is missing or `listen` fails, it logs the reason and exits with code 1 (R1.5, R3.6).

**Config.** `loadConfig` requires `WEB_ORIGIN` and `HISTORY_TO_REALTIME_TOKEN`, each non-empty after trimming. An error names the missing variable and never includes a value. There is no bypass flag (R3.6, R3.8).

**`POST /publish`.** Checks run in this order (R3.12):

| Step | Check | Failure |
|---|---|---|
| 1 | `Authorization` is exactly `Bearer <token>` and the token matches | 401 `unauthorized`. The body is not read |
| 2 | `Content-Length` is at most 10 240, and the streamed body stays within 10 240 bytes | 413 `payload_too_large`. Reading stops at the limit |
| 3 | `Content-Type` is `application/json`, the body parses as JSON, and it passes the strict `Event` schema | 400 `invalid_request` |
| 4 | Broadcast the parsed event | 202, empty body |

**Token compare.** `auth.ts` hashes the received token and the configured token with SHA-256 and compares the two digests with `crypto.timingSafeEqual`. Hashing gives both sides the same length, so a token of a different length neither throws nor returns early (R3.4). A header that is missing, not `Bearer`, or has an empty token is a 401 (R3.2). Any other token, including one for another link, fails the compare (R3.3).

**Event schema.** `realtime` keeps its own copy of the `Event` contract, checked with zod strict objects, and does not transform values (R4.1, R7.1):
- `id` and `requestId` are UUIDs, `seq` a positive integer, `at` an ISO 8601 datetime, `actor` one of `Alice`, `Bob`, `workflow`.
- `request.created` has all four fields in `changes`. `request.updated` and `request.undone` have at least one.
- `undoes` is a UUID, present on `request.undone` only.
- `title` is 1-200 characters and equal to its trimmed form. `assignee` is `null` or 1-50 characters and equal to its trimmed form.

The broadcast sends `JSON.stringify` of the parsed event, never the raw body (R2.4).

**WebSocket upgrade.** On the server's `upgrade` event (R5):
- A path other than `/ws` gets `HTTP/1.1 404 Not Found` and the socket is destroyed.
- An `Origin` header that is missing, or not exactly equal to `WEB_ORIGIN`, gets `HTTP/1.1 403 Forbidden` and the socket is destroyed. No prefix or pattern matching (R5.2, R5.3, R5.6).
- Otherwise `handleUpgrade` opens the connection and the `Broadcaster` adds the client.

The `WebSocketServer` has `maxPayload: 1024`. A client's `message` events are ignored. A client that sends more than 1 KB in one message is closed by `ws`, and the other clients are not affected (R5.4).

**Broadcaster.** Holds a `Set` of open clients. `broadcast(json)` sends to each client whose `readyState` is `OPEN`. Each send is wrapped in `try`/`catch` and has an error callback. A client that fails, closes or errors is removed and terminated, and the loop continues (R2.3). With no clients, `broadcast` does nothing and the route still returns 202 (R2.2). Nothing is stored (R1.7).

**Errors.** Every non-2xx response is an `ApiError` with `Content-Type: application/json` (R4.5).

| Cause | Status | `code` | `message` |
|---|---|---|---|
| Missing, malformed or wrong token | 401 | `unauthorized` | "Unauthorized." |
| Body over 10 KB | 413 | `payload_too_large` | "The request body is too large." |
| Wrong content type, malformed JSON, invalid event | 400 | `invalid_request` | "The request is invalid." |
| Unmatched route or unsupported method, including `GET /publish` | 404 | `not_found` | "Not found." The path is never included |
| Anything else | 500 | `internal_error` | "Something went wrong." The real error is logged on the server only |

Request headers and bodies are never logged, so the token cannot reach a log (R3.10).

**Rate limiting.** Not built. `SPEC.md` section 7 marks rate limiting n/a for `realtime`, so the check order starts at the token. Adding it needs a `SPEC.md` change first, and Express with `express-rate-limit`, or a hand-written limiter, in `realtime`.

### 2.4 history changes (task 2.5)

**Config.** `loadConfig` returns `{ webOrigin, realtimeUrl, historyToRealtimeToken }`. It throws if `REALTIME_URL` or `HISTORY_TO_REALTIME_TOKEN` is missing or blank, or if `REALTIME_URL` is not an `http:` or `https:` URL. Errors name the variable, never its value. `server.ts` already exits with code 1 on a thrown config error. No bypass flag (R6.9, R6.10).

**Publisher.**

```ts
// services/EventPublisher.ts
export interface EventPublisher {
  publish(event: Event): void   // returns at once, never throws
}
```

`HttpEventPublisher(realtimeUrl, token, fetch, logger, timeoutMs = 2000)`:
- `publish` starts `fetch(new URL('/publish', realtimeUrl), { method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }, body: JSON.stringify(event), signal })` and does not return the promise.
- `signal` comes from an `AbortController` aborted after `timeoutMs`, so a hung `realtime` cannot hold connections open.
- A status other than 202 logs a warning: "Publishing event seq N to realtime failed with status S." A rejection or abort logs: "Publishing event seq N to realtime failed: <error name>." Headers, the token and the body are never logged (R6.6, R6.10).
- The promise always ends in a `catch`, so there is no unhandled rejection.
- The response body is not read. Only the status is used.

**Wiring.** `TrackerService` takes an `EventPublisher` as a fourth constructor argument. In `append`, after `await this.store.append(event)` resolves, it calls `this.publisher.publish(event)` and returns the event. A failed append throws before publish, so an event that was not persisted is never published (R6.2). Publish is called inside the write queue, so publishes start in `seq` order. The response does not wait for them (R6.7).

`AppOptions` gets a required `publisher: EventPublisher`. `server.ts` passes an `HttpEventPublisher` built from config and the global `fetch`. The one test helper that calls `createApp` (`tests/support.ts`) passes a recording publisher. The Part 1 check order, the 401 for `Authorization` on `PATCH`, and all Part 1 responses are unchanged (R6.13).

**Files.** `services/history/.env.example` adds `REALTIME_URL=http://127.0.0.1:3002` and `HISTORY_TO_REALTIME_TOKEN=replace-with-a-long-random-value` (R6.11).

### 2.5 web: live events

**Configuration.** `web/.env.example` adds `NEXT_PUBLIC_REALTIME_URL=ws://127.0.0.1:3002`. The socket URL is that value plus `/ws`. `web` never has a service token (R7.5, R7.6).

**Sources.** Both sources implement one interface:

```ts
interface LiveEventSource {
  // onMessage gets the raw message data. onOpen runs on every successful connection.
  subscribe(handlers: { onMessage(data: unknown): void; onOpen(): void }): () => void
}
```

- `WebSocketSource(url, { createSocket, setTimer, clearTimer, random })` connects on `subscribe`, never on construction, so the static export's server render opens nothing. It never calls `send` (R5.4). On `close`, including a failed first attempt, it schedules a reconnect after `backoff(attempt, random)`. A successful `open` resets `attempt` to 0 and calls `onOpen` (R9.1-R9.4). The function returned by `subscribe` closes the socket and cancels any pending timer.
- `BroadcastChannelSource(channel)` passes each `message` event's `data` to `onMessage`. It never calls `onOpen`.
- `createLiveEventSource(channel)` returns a `BroadcastChannelSource` in demo mode when a channel exists, a source that does nothing in demo mode without one (R11.7), and a `WebSocketSource` otherwise. In normal mode it throws a setup error if `NEXT_PUBLIC_REALTIME_URL` is not set, like `createTrackerClient` does for `NEXT_PUBLIC_HISTORY_URL`. Demo mode never creates a WebSocket (R11.1).

**Backoff.** `backoff(attempt, random) = cap * (0.5 + random() * 0.5)`, where `cap = min(30 000, 1 000 * 2^attempt)` ms. Attempt 0 waits 0.5-1 s, attempt 1 waits 1-2 s, and so on up to 15-30 s. The random half spreads out many windows reconnecting at once (R9.2).

**One code path.** `handleLiveMessage(data, appliedSeq)` is a pure function used for both sources (R8.8, R11.3):

1. If `data` is not a string, or `JSON.parse` throws, or `eventSchema.safeParse` fails: `{ kind: 'invalid' }`. `web` uses its existing strict `eventSchema` from the requests feature.
2. If `appliedSeq` is undefined, because the request list has not loaded yet: `{ kind: 'not_ready' }`. The list fetch will include the event.
3. If `event.seq <= appliedSeq`: `{ kind: 'duplicate' }` (R8.4).
4. If `event.seq === appliedSeq + 1`: `{ kind: 'apply', event }` (R8.5).
5. Otherwise: `{ kind: 'gap' }` (R8.6).

Out-of-order delivery needs no extra rule (R8.7). An early event causes a gap and a refetch, and the late event that follows is then a duplicate.

**Applying.** `applyEvent(list, event)` returns a new `ListRequestsResponse` with `lastSeq: event.seq`:
- `request.created` appends `{ id: event.requestId, ...event.changes }`.
- `request.updated` and `request.undone` merge `changes` into the matching request.
- If a created event's id already exists, or an update refers to an unknown id, it returns `null`, and the hook treats it as a gap.

**Hook.** `useLiveEvents()` gets the source from `LiveEventSourceProvider`, subscribes in a `useEffect`, and returns the latest announcement text.
- The applied seq is read from the TanStack Query cache on each message: `getQueryData(requestsQueryKey)?.lastSeq`. Nothing is copied into Zustand or `useState`, except the announcement text, which is UI state (R8.3).
- `apply`: `setQueryData(requestsQueryKey, applied)`, then `invalidateQueries(eventsQueryKey(event.requestId))` so an open history panel refetches. Then it sets the announcement.
- `gap`, or `applyEvent` returning `null`: `invalidateQueries(requestsQueryKey)` and `invalidateQueries(['events'])`. The refetched `lastSeq` becomes the applied seq.
- `onOpen`: the same refetch. It runs on every connection, including the first, which also covers events published between the first list fetch and the socket opening (R9.4).
- `invalid`, `not_ready`, `duplicate`: nothing happens.

The history feature's `index.ts` exports `eventsQueryKey` so that the realtime feature imports it through the public interface (`SPEC.md` section 4).

**Interaction with own writes.** A window also receives its own events from `realtime`. Its mutations still invalidate as in Part 1. Whichever arrives first wins: if the live event comes first, it is applied and announced, and the refetch changes nothing. If the refetch comes first, the live event is a duplicate and is not announced. An in-flight refetch that returns older data lowers `lastSeq`, and the next live event becomes a gap, which refetches again. The cache always converges on `history`.

**Without realtime.** If the socket never opens, `WebSocketSource` keeps retrying in the background. Reads and writes go through `HttpClient` as before (R9.6).

### 2.6 web: announcements (task 2.8)

`LiveUpdates` renders `<p role="status" aria-live="polite" className="visually-hidden">{text}</p>`. It is always in the DOM, so screen readers register it before the first message. It is never `assertive` (R10.2). `globals.css` gets a standard `.visually-hidden` class.

`announcement(event)` returns a short message with the actor as text and no user-entered title:

| Event type | Message |
|---|---|
| `request.created` | "Alice created a request." |
| `request.updated` | "Bob updated a request." |
| `request.undone` | "Alice undid a change." |

Only the `apply` outcome sets the text (R10.3). `LiveUpdates` is mounted once in `page.tsx`, inside `<header>`.

Known limitation: if the same message is set twice in a row, React does not change the DOM, so some screen readers announce it once.

### 2.7 Demo mode tab sync (task 2.9)

**One channel per tab.** `createDemoChannel()` returns `new BroadcastChannel('request-tracker:demo:events')` in demo mode, or `undefined` when not in demo mode, during the server render, or when `BroadcastChannel` is not defined. `Providers` creates it once and passes the same object to `createTrackerClient(channel)` and `createLiveEventSource(channel)`. A `BroadcastChannel` object never receives its own messages, so a tab does not hear its own changes.

**No overwrites.** `DemoClient` treats `localStorage` as the shared log and its engine as a copy of it:
- At the start of every method, `syncFromStorage()` reads `DEMO_EVENTS_KEY`. If the value parses and passes the same checks as at load (zod, contiguous `seq`, the reducer), and it has more events than the engine's own copy, the engine is rebuilt from it with `createEngine`. If the key is missing, invalid or unreadable, or the saved log has the same number of events or fewer, the in-memory log is kept. The "more events" rule is needed because a change that failed to save stays in memory (`SPEC.md` section 5), so the saved log can be shorter than the copy. Rebuilding from it would drop that change, and the Part 1 test T-1.97 would fail. An invalid stored log is replaced on the next successful save. The reset notice is still shown only for invalid data at load, as in Part 1.
- A write then runs on the engine as synced, so its `seq` follows the latest saved event, and saves the whole log (R11.4, R11.5).
- The read, change and save run synchronously in one task, with no `await` between them.
- After a successful save, `DemoClient` posts `JSON.stringify(event)` on the channel. If the save failed, nothing is posted, because other tabs could not read the change from storage.

**Receiving.** The other tab's `BroadcastChannelSource` passes the string to `useLiveEvents`, which runs the same `handleLiveMessage` and the same apply, gap, duplicate and announcement steps as for WebSocket messages (R11.3). A gap refetch calls `DemoClient.listRequests`, which syncs from storage first.

**Limits.** Browsers do not lock `localStorage` across tabs. Two tabs writing in the same few milliseconds can still lose one change. This is a demo-only limit, and demo mode makes no security or consistency guarantees (R11.8). Without `localStorage`, each tab keeps its own in-memory log and nothing is broadcast.

### 2.8 Trust boundaries

| Boundary | Untrusted input | Control |
|---|---|---|
| Any caller to `realtime` `POST /publish` | Header, body | Bearer token compared in constant time, checked before the body is read. 10 KB limit. Strict zod `Event` schema (R3, R4) |
| Browser to `realtime` `/ws` | Upgrade request, client messages | Exact `Origin` match with `WEB_ORIGIN`. Missing `Origin` rejected. Client messages ignored, `maxPayload` 1 KB. The origin check grants receiving only (R5) |
| `history` to `realtime` | Response | Only the status is used. Any non-202 or failure is logged and ignored (R6.6) |
| `realtime` to `web` | Every WebSocket message | `handleLiveMessage`: JSON parse and strict zod, then the `seq` rules (R8) |
| Other tab to `web` (demo) | Every `BroadcastChannel` message | The same `handleLiveMessage` (R11.3) |
| `localStorage` to `DemoClient` | Stored log, at load and before each operation | The Part 1 checks. Invalid data is never adopted (R11.4) |
| Secrets | `HISTORY_TO_REALTIME_TOKEN` | Only in `services/history/.env` and `services/realtime/.env`. Never logged, sent to clients or put in `NEXT_PUBLIC_` (R3.10, R6.10, R7.5) |

There is still no login and no TLS. `realtime` broadcasts every event to any page served from `WEB_ORIGIN`. That data is the same as what `GET /requests` returns to any browser.

### 2.9 README (tasks 2.5 and 2.9)

In task 2.5, the README gets:
- `realtime` in the packages table, and `cp services/realtime/.env.example services/realtime/.env` in the setup steps.
- A note that `history` will not start without `REALTIME_URL` and `HISTORY_TO_REALTIME_TOKEN`, and that the token must be the same long random value in both `.env` files, for example from `openssl rand -hex 32`.
- `npm run dev -w realtime` with its URL, and a note that saving still works when `realtime` is not running.

In task 2.9, a `docs(repo)` commit moves Part 2 from "Planned" to "What is built": live updates between windows, and tab sync in demo mode. It describes only what exists and works (R13.3).

### 2.10 Packages

| Package | Dependencies | Dev dependencies |
|---|---|---|
| `services/realtime` | `ws`, `zod` | `typescript`, `tsx`, `vitest`, `@vitest/coverage-v8`, `@types/ws`, `@types/node` |
| `services/history` | no change. Uses Node 24's global `fetch` | no change |
| `web` | no change. Uses the browser's `WebSocket` and `BroadcastChannel` | no change |

`@types/ws` is a dev-only type definition allowed by `SPEC.md` section 14, and will be listed in the PR. Versions are checked when installing.

### 2.11 Testing approach

- `realtime` tests start `createRealtimeServer` on port 0 and use the `ws` client and `fetch`. Tests wait on events and promises, never on fixed sleeps. Each test generates its tokens with `crypto.randomBytes`.
- "No client received anything" is proven by publishing a second, valid event and checking that it is the first message the client receives.
- `history` tests use the recording publisher for wiring, and `HttpEventPublisher` tests use a fake `fetch` and fake timers.
- `web` unit tests cover the pure functions. Hook and component tests use a fake `LiveEventSource` that the test drives, and the test fake `TrackerClient` from Part 1. `WebSocketSource` tests use a fake socket, fake timers and a fixed `random`.
- Every test name starts with its ID from section 4.
- At the end of Part 2, coverage is reported for `realtime` against 80%, and `npm audit` is run in each package without upgrading anything (R12.7, R12.8).

### 2.12 Verification for tasks without tests

| Item | Verification |
|---|---|
| `chore(realtime)` setup in 2.1 | `npm install` at the root succeeds. `npm run typecheck -w realtime` and `npm test -w realtime` pass. `services/realtime/.env.example` has placeholders only |
| Startup in 2.1-2.4 | `npm run dev -w realtime` listens on `127.0.0.1:3002`. Without `WEB_ORIGIN` or the token it exits with code 1, and the message names the variable only |
| `POST /publish` without a token | `curl -i -X POST http://127.0.0.1:3002/publish` returns 401 (demo script step 10) |
| README in 2.5 | Follow the README from a fresh clone: copy the three `.env.example` files, set the token, start `history`, `realtime` and `web` |
| README in 2.9 | Part 2 is listed under "What is built" and not under "Planned". Each statement matches behavior that exists |

## 3. Functional test specs

Rows with a task are covered by component tests with a fake live source. Rows marked "User check" are confirmed by the user and are never ticked by an agent.

| ID | Scenario | Given | When | Then | Task |
|---|---|---|---|---|---|
| F-2.1 | New request appears live | Windows A and B are open | A creates a request | It appears in B's list without a refresh | 2.6 |
| F-2.2 | Edit appears live | Both windows show a request | A changes its priority to high | B shows "high" without a refresh | 2.6 |
| F-2.3 | Undo appears live | B has the request's history panel open | A clicks Undo | B's list and history panel show the undo | 2.6 |
| F-2.4 | Same change delivered twice | B has applied a change | The same event arrives again | B shows the change once | 2.6 |
| F-2.5 | Missed change | B missed one event | The next event arrives | B refetches and shows both changes | 2.6 |
| F-2.6 | Bad message | B is open | A message that is not a valid event arrives | Nothing changes and nothing is announced | 2.6 |
| F-2.7 | Saving with realtime down | `realtime` is stopped | I create, edit and undo | Each works as in Part 1 | 2.5 |
| F-2.8 | Catch up after reconnect | B lost its connection while A made changes | B reconnects | B shows A's changes | 2.7 |
| F-2.9 | Screen reader hears a live change | B is open with a screen reader | Bob updates a request in A | B announces "Bob updated a request." politely | 2.8 |
| F-2.10 | No repeat announcement | B has announced a change | The same event arrives again | Nothing new is announced | 2.8 |
| F-2.11 | Demo tabs sync | Two demo tabs are open | I create a request in tab A | It appears in tab B without a refresh | 2.9 |
| F-2.12 | Demo tabs keep both changes | Two demo tabs are open | I edit in tab A, then create in tab B, then refresh both | Both tabs show both changes | 2.9 |
| F-2.13 | Part 2 done | `history`, `realtime` and `web` running, two windows open | I create, edit and undo in one | The other window shows each change without a refresh | User check |
| F-2.14 | Demo tab sync on the live link | Two tabs of the GitHub Pages demo | I make changes in each | Each tab shows the other's changes, and nothing is lost after a refresh | User check |

## 4. Technical test specs

Levels: Unit (one module), API (a service over HTTP or WebSocket on port 0), Hook (a React hook with RTL's `renderHook`), Component (React with RTL), Contract (the Part 1 shared suite).

### realtime

| ID | Level | Component | Case | Expected | Task |
|---|---|---|---|---|---|
| T-2.1 | Unit | realtime test setup | A trivial test | Passes under strict TypeScript | 2.1 |
| T-2.2 | API | `GET /health` | Request | 200 with only `{ "status": "ok" }` | 2.1 |
| T-2.3 | API | `POST /publish` | Valid token and event, one client connected | 202. The client receives the event as JSON, equal to the body | 2.1 |
| T-2.4 | API | `POST /publish` | Valid event, three clients connected | All three receive it | 2.2 |
| T-2.5 | API | `POST /publish` | One of three clients closed before the publish | 202. The other two receive it | 2.2 |
| T-2.6 | Unit | Broadcaster | One client's `send` throws | The others still receive it. The failing client is removed | 2.2 |
| T-2.7 | API | `POST /publish` | No clients connected | 202 | 2.2 |
| T-2.8 | API | `/ws` | A client connects after two publishes | It receives only later events. Nothing is replayed | 2.2 |
| T-2.9 | Unit | realtime `loadConfig` | `HISTORY_TO_REALTIME_TOKEN` missing or blank | Throws. The message names the variable and has no value | 2.3 |
| T-2.10 | API | `POST /publish` | No `Authorization` header | 401 `unauthorized`. No client receives anything | 2.3 |
| T-2.11 | API | `POST /publish` | Wrong token of the same length | 401 `unauthorized` | 2.3 |
| T-2.12 | API | `POST /publish` | Token of a different length | 401 `unauthorized`, with no 500 | 2.3 |
| T-2.13 | API | `POST /publish` | Another link's token, generated in the test | 401 `unauthorized` | 2.3 |
| T-2.14 | API | `POST /publish` | `Basic <token>`, `Bearer` with no token, `Bearer` with nothing after it, the token with no scheme, the token after two spaces, and a server configured with an empty token. A token with a trailing space is not tested: the HTTP layer strips the space before the server sees it | 401 `unauthorized` for each | 2.3 |
| T-2.15 | API | check order | No token and malformed JSON | 401, not 400 | 2.3 |
| T-2.16 | API | check order | No token and an 11 KB body | 401, not 413 | 2.3 |
| T-2.17 | API | `POST /publish` | Valid token and an 11 KB body | 413 `payload_too_large` | 2.3 |
| T-2.18 | API | `POST /publish` | Valid token and malformed JSON, or a non-JSON content type | 400 `invalid_request` | 2.3 |
| T-2.19 | API | `POST /publish` | Valid token and an invalid event: unknown field, wrong type, `undoes` on `request.updated`, `request.created` missing a field, untrimmed title | 400 `invalid_request` for each. No client receives anything | 2.3 |
| T-2.20 | API | routes | `GET /publish` and an unknown path | 404 `not_found` `ApiError`, with no path in the message | 2.3 |
| T-2.21 | API | errors | The broadcaster throws | 500 `internal_error` with the generic message. The error is logged | 2.3 |
| T-2.22 | API | logs | Run T-2.10 to T-2.21 with a recording logger | The token never appears in a log line or a response | 2.3 |
| T-2.23 | Unit | realtime `loadConfig` | `WEB_ORIGIN` missing or blank | Throws. The message names the variable | 2.4 |
| T-2.24 | API | `/ws` upgrade | `Origin` equals `WEB_ORIGIN` | Connection opens | 2.4 |
| T-2.25 | API | `/ws` upgrade | Another origin, and `WEB_ORIGIN` followed by `.evil.test` | Rejected with 403. No connection | 2.4 |
| T-2.26 | API | `/ws` upgrade | No `Origin` header | Rejected with 403 | 2.4 |
| T-2.27 | API | upgrade | Upgrade on a path other than `/ws` | Rejected with 404 | 2.4 |
| T-2.28 | API | `/ws` | A client sends a message | No other client receives it. A later publish still reaches everyone | 2.4 |
| T-2.29 | API | `/ws` | A client sends a message over 1 KB | That client is closed. Other clients still receive the next publish | 2.4 |

### history

| ID | Level | Component | Case | Expected | Task |
|---|---|---|---|---|---|
| T-2.30 | Unit | history `loadConfig` | `REALTIME_URL` or `HISTORY_TO_REALTIME_TOKEN` missing or blank | Throws. The message names the variable and has no value | 2.5 |
| T-2.31 | Unit | history `loadConfig` | `REALTIME_URL` is not an `http:` or `https:` URL | Throws | 2.5 |
| T-2.32 | API | publish wiring | Create, update and undo | The publisher receives each response's event, once, in `seq` order | 2.5 |
| T-2.33 | API | publish wiring | At the moment publish is called | The event is already in the event log file | 2.5 |
| T-2.34 | API | publish wiring | 400, 404, 409 and a failed append | Nothing is published | 2.5 |
| T-2.35 | Unit | `HttpEventPublisher` | Publish | One `POST` to `<REALTIME_URL>/publish` with `Authorization: Bearer <token>`, JSON content type and the event as body | 2.5 |
| T-2.36 | Unit | `HttpEventPublisher` | `fetch` rejects | `publish` does not throw. One warning that has no token | 2.5 |
| T-2.37 | Unit | `HttpEventPublisher` | `fetch` returns 401 or 500 | One warning with the status and no token | 2.5 |
| T-2.38 | Unit | `HttpEventPublisher` | `fetch` never settles (fake timers) | `publish` returns at once. The request is aborted after the timeout and a warning is logged | 2.5 |
| T-2.39 | API | saving | `HttpEventPublisher` with a `fetch` that never settles | `POST /requests` returns 201 | 2.5 |
| T-2.40 | API | saving | `HttpEventPublisher` with a `fetch` that rejects | Create returns 201, the next write also succeeds, and the log holds both events | 2.5 |

### web

| ID | Level | Component | Case | Expected | Task |
|---|---|---|---|---|---|
| T-2.41 | Unit | `handleLiveMessage` | Not a string, or not JSON | `invalid` | 2.6 |
| T-2.42 | Unit | `handleLiveMessage` | JSON that fails the strict event schema | `invalid` | 2.6 |
| T-2.43 | Unit | `handleLiveMessage` | List not loaded | `not_ready` | 2.6 |
| T-2.44 | Unit | `handleLiveMessage` | `seq` equal to or below the applied seq | `duplicate` | 2.6 |
| T-2.45 | Unit | `handleLiveMessage` | `seq` one above the applied seq | `apply` with the parsed event | 2.6 |
| T-2.46 | Unit | `handleLiveMessage` | `seq` two or more above | `gap` | 2.6 |
| T-2.47 | Unit | `applyEvent` | Created, updated and undone events | The list changes as the reducer would, `lastSeq` is the event's `seq`, and the input is not mutated | 2.6 |
| T-2.48 | Unit | `applyEvent` | Update for an unknown id, or a create for an existing id | Returns `null` | 2.6 |
| T-2.49 | Hook | `useLiveEvents` | `apply` | The list cache has the change and the new `lastSeq`. That request's events query is invalidated | 2.6 |
| T-2.50 | Hook | `useLiveEvents` | `gap` | `listRequests` is called again and the cache holds its result | 2.6 |
| T-2.51 | Hook | `useLiveEvents` | Events 6 then 5 arrive with applied seq 4 | One refetch. Event 5 is then ignored | 2.6 |
| T-2.52 | Hook | `useLiveEvents` | `invalid` and `duplicate` | The cache is unchanged and there is no refetch | 2.6 |
| T-2.53 | Component | page | A live update for the selected request | The list and the history panel show it | 2.6 |
| T-2.54 | Unit | `createLiveEventSource` | Normal mode without `NEXT_PUBLIC_REALTIME_URL` | Throws a setup error | 2.6 |
| T-2.55 | Unit | `backoff` | Attempts 0-10 with `random` returning 0 and close to 1 | Between half the cap and the cap. Never above 30 000 ms | 2.7 |
| T-2.56 | Unit | `WebSocketSource` | The socket closes, or the first connect fails | A new socket is created after the backoff delay (fake timers) | 2.7 |
| T-2.57 | Unit | `WebSocketSource` | A reconnect succeeds | `onOpen` is called and the next delay starts from attempt 0 | 2.7 |
| T-2.58 | Unit | `WebSocketSource` | Messages and unsubscribe | `send` is never called. Unsubscribe closes the socket and cancels a pending reconnect | 2.7 |
| T-2.59 | Hook | `useLiveEvents` | `onOpen` | `listRequests` is called. The applied seq is the refetched `lastSeq` | 2.7 |
| T-2.60 | Component | page | The source never connects | Create, edit and undo work through the client | 2.7 |
| T-2.61 | Component | `LiveUpdates` | Render | One element with role `status` and `aria-live="polite"` | 2.8 |
| T-2.62 | Component | `LiveUpdates` | Applied created, updated and undone events | Shows "Alice created a request.", "Bob updated a request." and "Alice undid a change." | 2.8 |
| T-2.63 | Component | `LiveUpdates` | Duplicate, gap, invalid and not-ready messages | The text does not change | 2.8 |
| T-2.64 | Unit | `DemoClient` | Two clients on one `localStorage`: A creates, then B creates | The saved log has both events, with `seq` 1 and 2 | 2.9 |
| T-2.65 | Unit | `DemoClient` | B lists after A's change | B's result includes A's change | 2.9 |
| T-2.66 | Unit | `DemoClient` | A successful save, and a failed save | The first posts the event as a JSON string on the channel. The second posts nothing | 2.9 |
| T-2.67 | Unit | `DemoClient` | The saved log becomes invalid mid-session, then a change is made | The in-memory log is kept and saved with the change | 2.9 |
| T-2.68 | Unit | `BroadcastChannelSource` | A message event | `onMessage` receives its `data` unchanged | 2.9 |
| T-2.69 | Hook | `useLiveEvents` | Demo mode: valid next event, duplicate, gap and invalid data on the channel | The same outcomes as T-2.49 to T-2.52, through the same `handleLiveMessage` | 2.9 |
| T-2.70 | Unit | `createDemoChannel`, `createLiveEventSource` | `BroadcastChannel` undefined, and not in demo mode | Returns `undefined` and a source that does nothing. No WebSocket is created in demo mode | 2.9 |
| T-2.71 | Contract | `DemoClient` | The Part 1 contract suite, with a channel | Passes | 2.9 |
| T-2.72 | Hook | `useLiveEvents` | Event 2 is applied while an older list fetch is running, and the old response lands | The cache ends at `lastSeq` 2 | 2.6 |
| T-2.73 | Unit | `realtime` feature | Every source and test file in the feature | None imports `requests/api/schemas`. The requests index exports `eventSchema` and `ListRequestsResponse` | 2.6 |
| T-2.74 | Unit | realtime `loadConfig` | `HISTORY_TO_REALTIME_TOKEN` is `replace-with-a-long-random-value`, or under 32 characters | Throws. The message names the variable and has no value. 32 characters or more is accepted | 2.3 |
| T-2.75 | Unit | history `loadConfig` | `HISTORY_TO_REALTIME_TOKEN` is `replace-with-a-long-random-value`, or under 32 characters | Throws. The message names the variable and has no value. 32 characters or more is accepted | 2.5 |
| T-2.76 | Unit | realtime `readBody` | `Content-Length` over 10 KB | Rejects with 413 before any of the body is read. A body of exactly 10 KB is read | 2.3 |
| T-2.77 | Unit | `DemoClient` | The saved log has the same number of events as the in-memory log, with different content | The in-memory log is kept | 2.9 |
