# Design: Part 1 MVP

Derived from the approved `requirements.md` and `SPEC.md`. If this document and `SPEC.md` disagree, `SPEC.md` wins. Requirement references are written `R<n>.<criterion>`, for example R5.11.

## 1. Scope

### In scope
- The `history` service: event model, reducer, `buildUndo`, JSONL persistence, the Part 1 REST endpoints, validation and the Part 1 security controls (R1-R9).
- The `web` app as a single page: request list, create form, edit form with optimistic update, history panel, Undo button and "Viewing as" dropdown (R10-R17, R21).
- Demo mode: a `DemoClient` that simulates `history` in `localStorage`, published to GitHub Pages as a static export (R18, R19).
- README for Part 1 (R20), tests and coverage reporting (R22).

### Not in scope
- `realtime`, `workflow`, all service tokens, the workflow token path on `PATCH`, 403, the `PATCH` 409 and the outbox (Parts 2 and 3).
- Live updates, `BroadcastChannel` tab sync, run status, the status bar (Parts 2-4).
- Integration tests across services, Playwright and axe checks (Part 4).
- Filters. `SPEC.md` section 6 lists filters as Zustand state, but no Part 1 task builds them.

## 2. Technical design

### 2.1 Overview

```
 Browser
 +---------------------------------------------------------------+
 |  web (static export, single page)                             |
 |                                                               |
 |  components --> hooks (TanStack Query) --> TrackerClient      |
 |       |                                      |           |    |
 |       v                                      v           v    |
 |  Zustand (selectedRequestId, viewingAs)  HttpClient  DemoClient
 |                                              |           |    |
 +----------------------------------------------|-----------|----+
                                                | REST      | localStorage
                                                v           
                                  history :3001 (127.0.0.1)
                                  routes > services > repositories
                                                |
                                                v
                                  services/history/data/events.jsonl
```

Normal mode: `web` talks to `history` over REST at `NEXT_PUBLIC_HISTORY_URL`. Demo mode: `web` never makes a network call to a service, and `DemoClient` stores the event log in `localStorage`.

### 2.2 Repository layout (created only as tasks need it)

```
request-tracker/
  package.json              # npm workspaces: services/history, web
  .gitignore                # node_modules, .env, services/history/data/, coverage, web/.next, web/out
  .github/workflows/pages.yml   # task 1.18
  services/history/
    package.json  tsconfig.json  vitest.config.ts  .env.example
    src/
      server.ts             # entry: loads config, creates app, listens
      config/               # loadConfig
      domain/               # types, reducer, buildUndo, errors
      repositories/         # EventStore interfaces, JsonlEventStore
      services/             # TrackerService
      routes/               # createApp, schemas, error handler
    tests/
  web/
    package.json  tsconfig.json  next.config.ts  vitest.config.ts  .env.example
    src/
      app/                  # layout.tsx, page.tsx, providers.tsx
      features/requests/    # list, create, edit, viewing as, demo banner, TrackerClient and both clients
      features/history/     # history panel, Undo button
      shared/ui/            # Button, Input, Select, Badge
      shared/hooks/         # useUiStore (Zustand)
```

`features/realtime`, `features/workflow` and `shared/lib` are not created in Part 1.

### 2.3 history service

**Runtime.** Node 24, TypeScript `strict: true`, Express. Scripts: `dev` runs `tsx --env-file=.env src/server.ts`, `test` runs Vitest, `typecheck` runs `tsc --noEmit`. Installed versions are checked before using an API (Express 5 in particular).

**config/ `loadConfig(env)`** returns `{ webOrigin }`. It throws if `WEB_ORIGIN` is missing or empty, and `server.ts` then logs the reason and exits with code 1 (R8.6). No other environment variable is read in Part 1 (R8.7).

**server.ts** calls `loadConfig(process.env)`, then `createApp({ webOrigin })`, then listens on port 3001 at host `127.0.0.1`. Host and port are constants in Part 1, because `SPEC.md` defines no variables for them (R8.4).

**domain/**
- Types copied from `SPEC.md` section 5: `Request`, `Event`, `Actor`, and `UserActor = 'Alice' | 'Bob'`.
- `reduce(events: readonly Event[]): Request[]`. Pure. Returns requests in creation `seq` order. `request.created` adds a request from `changes`. `request.updated` and `request.undone` merge `changes` into the existing request. It never mutates its input (R2.1-R2.5).
- `buildUndo(events: readonly Event[], requestId: string)` returns `{ target: Event, changes }` or `null` for "nothing to undo" (R3.1).
  - Undone ids = the set of `undoes` values among the request's events.
  - Target = the latest `request.updated` event for `requestId` whose id is not in that set.
  - `changes` = for each field in `target.changes`, the value from `reduce` over all events with `seq` lower than `target.seq` (R3.2, R3.3).
  - Creation and undo events are never candidates (R3.5).
- Domain errors: `NotFoundError`, `NoOpChangeError`, `NothingToUndoError`.

**repositories/**
- `EventReader { readAll(): readonly Event[] }` and `EventWriter { append(event: Event): Promise<void> }`, so read-only code does not depend on writing (`SPEC.md` section 9).
- `JsonlEventStore.open(path, logger)` creates the parent folder if missing, reads the file once and keeps the events in memory. `append` writes one JSON line with `fs.promises.appendFile` and adds the event to memory only after the write resolves (R4.1, R4.3).
- Loading rules (R4.5, R4.6). Each line is parsed with `JSON.parse` and checked with the `Event` zod schema.
  - A **truncated last line** is the final line of a file that does not end with a newline and that fails to parse. It is removed, and a warning logs the number of bytes removed, never the content.
  - Any other line that fails to parse or fails the schema is **corrupt**. `open` throws and the server does not start.
  - An empty file or a missing file gives an empty log.

**services/ `TrackerService`** depends on `EventReader & EventWriter`, a `Clock { now(): Date }` and `newId(): string` (default `crypto.randomUUID`), all injected (R22.4).
- All writes run through one promise chain (`runExclusive`), so each write reads the current log, assigns `seq = last seq + 1` (1 for an empty log), appends and resolves before the next write starts (R4.2, R2.6).
- `listRequests()` returns `{ requests: reduce(all), lastSeq }`, where `lastSeq` is the last event's `seq` or 0 (R5.2, R5.11).
- `createRequest({ title, priority, actor })` builds a `request.created` event with all four fields and the defaults (R5.3, R5.4).
- `updateRequest(id, { actor, changes })` throws `NotFoundError` for an unknown id, throws `NoOpChangeError` if every given field equals the current value, and otherwise appends `request.updated` with `changes` as sent, already trimmed (R7.6).
- `listEvents(id)` returns the request's events in `seq` order, or throws `NotFoundError`.
- `undo(id, actor)` throws `NotFoundError` for an unknown id, calls `buildUndo`, throws `NothingToUndoError` on `null`, and otherwise appends `request.undone` with `undoes: target.id` (R3.7).

**routes/ `createApp(options)`** is async because it opens the store. Options: `webOrigin`, `dataFile` (default `services/history/data/events.jsonl`, resolved from the package folder), `rateLimit` (default `{ limit: 60, windowMs: 60_000 }`), and optional `clock`, `newId` and `logger` for tests (R4.7, R8.3).

Middleware order, which gives the check order in R6.5:

| Order | Step | Rejection |
|---|---|---|
| 1 | `helmet()` | none, sets headers (R8.1) |
| 2 | `cors({ origin: webOrigin })` | no CORS headers for other origins, never `*` (R8.2) |
| 3 | `express-rate-limit` on `POST` and `PATCH` only, keyed by IP | 429 `rate_limited` (R6.4) |
| 4 | `PATCH` only: reject any `Authorization` header. Runs before `express.json`, so the body is not read | 401 `unauthorized` (R5.10) |
| 5 | `express.json({ limit: '10kb' })` | 413 `payload_too_large`, 400 `invalid_request` for malformed JSON (R6.2, R6.3) |
| 6 | zod: path `:id` is a UUID, body matches a strict schema | 400 `invalid_request` (R7.1) |
| 7 | `TrackerService` call | 404 `not_found`, 400 `invalid_request` for a no-op, 409 `nothing_to_undo` |
| 8 | unmatched route or unsupported method | 404 `not_found` (R6.8) |
| 9 | error handler | maps errors to `ApiError`, and anything unexpected to 500 `internal_error` (R6.7), see 2.6 |

Body schemas (strict, unknown keys rejected):

| Endpoint | Schema |
|---|---|
| `POST /requests` | `title`: string, trimmed, 1-200; `priority`: optional enum; `actor`: `Alice` or `Bob` |
| `PATCH /requests/:id` | `actor`: `Alice` or `Bob`; `changes`: strict object with optional `title` (as above), `priority`, `status`, `assignee` (`null` or string trimmed 1-50), at least one key |
| `POST /requests/:id/undo` | `actor`: `Alice` or `Bob` |

Lengths are JavaScript string lengths after `trim()` (R7.2, R7.4). `actor: "workflow"` fails the enum and returns 400 (R7.7).

### 2.4 web app

**Runtime.** Next.js App Router, React, TypeScript strict. `next.config.ts` sets `output: 'export'` for every build and sets `basePath: '/request-tracker'` only when `NEXT_PUBLIC_DEMO === 'true'` (R19.1, R19.2). No API routes or server actions (R9.2). Next.js loads `web/.env` itself.

**app/** stays thin:
- `layout.tsx`: `<html lang="en">`, page title, and `Providers`.
- `providers.tsx` (client component): `QueryClientProvider` and `TrackerClientProvider`, which puts the client from `createTrackerClient()` in React context.
- `page.tsx`: composes the features through their `index.ts`. It has a header (title, `ViewingAsSelect`, `DemoBanner`), the create form, the request list and, for the selected request, the edit form, the Undo button and the history panel. It is one column on narrow screens and two columns on wide ones (R21.6).

**State owners (R17).**

| State | Owner |
|---|---|
| Request list | TanStack Query key `['requests']` |
| Events for a request | TanStack Query key `['events', requestId]` |
| `selectedRequestId`, `viewingAs` | Zustand store `useUiStore` in `shared/hooks/`, no `persist` middleware, `viewingAs` defaults to `Alice` (R16.1, R16.3) |
| Form drafts, field errors | `useState` in the form |

The store holds only the selected id, never a request object. The "can undo" state and the selected request are computed from query data on each render, not stored (R17.2).

**features/requests/api/**
- `TrackerClient` interface (R10.1):

  | Method | Calls | Returns |
  |---|---|---|
  | `listRequests()` | `GET /requests` | `{ requests, lastSeq }` |
  | `createRequest({ title, priority?, actor })` | `POST /requests` | `Event` |
  | `updateRequest(id, { actor, changes })` | `PATCH /requests/:id` | `Event` |
  | `listEvents(id)` | `GET /requests/:id/events` | `Event[]` |
  | `undo(id, { actor })` | `POST /requests/:id/undo` | `Event` |

- `TrackerError` is the only error a client throws. Fields: `kind` (`'api'`, `'network'` or `'invalid_response'`), `status` and `code` when `kind` is `'api'`, and `message`, which is safe to show.
- `schemas.ts`: zod schemas for `Request`, `Event` (a discriminated union on `type`, with `undoes` required on `request.undone` and absent otherwise), the list response, `ApiError`, and the create, edit and undo inputs. The input schemas use the same limits as `history` and are also used by the forms and the demo engine.
- `HttpClient(baseUrl, fetch)`:
  - Sends JSON with `Content-Type: application/json`.
  - On 2xx, parses with the response schema. A parse failure throws `TrackerError('invalid_response')` with the generic message, and logs the zod issues only when `NODE_ENV === 'development'` (R10.3, R10.9-R10.12).
  - On non-2xx, parses the `ApiError` body and throws `TrackerError('api')` with `history`'s message. An unparseable error body counts as `invalid_response`.
  - A rejected `fetch` throws `TrackerError('network')` with the generic message.
- `engine/`: an in-memory copy of the Part 1 `history` behavior, as `SPEC.md` section 3 requires `web` to keep its own copy. It contains the reducer, `buildUndo`, input validation, defaults, `seq`, error codes and messages. Each operation returns either a value or `{ status, code, message }`. `DemoClient` and the test fake both use it.
- `DemoClient(storage)`, see 2.5.
- `createTrackerClient()` returns `new DemoClient(window.localStorage)` when `NEXT_PUBLIC_DEMO === 'true'`, otherwise `new HttpClient(NEXT_PUBLIC_HISTORY_URL, fetch)` (R18.1). It runs only in the browser.
- `testing/fakeHistoryFetch.ts` (test-only): a `fetch` that routes method and path to the engine and returns real `Response` objects with `history`'s status codes and JSON bodies.
- `testing/trackerClientContract.ts` (test-only): `runTrackerClientContract(name, makeClient)` (R10.5-R10.7). It is grown task by task, one method at a time. `HttpClient` runs it with `fakeHistoryFetch`. `DemoClient` runs it with jsdom's `localStorage`, cleared before each test.

Why the engine backs the fake: the contract cases need state, for example "two undos in a row". A scripted fake would need a hand-written response per case and could drift from the rules. Backing the fake with the engine tests `HttpClient`'s HTTP mapping against realistic responses, while `history`'s own API tests remain the authority for server behavior.

**features/requests/hooks/**
- `useRequests()`: `useQuery(['requests'])`.
- `useCreateRequest()`: not optimistic. On success it invalidates `['requests']`. On error it exposes the message; if the error is `invalid_response`, it invalidates `['requests']` after the error is set (R12.3, R12.4, R10.13).
- `useUpdateRequest()`: optimistic (R13.3, R13.4).
  - `onMutate`: cancel `['requests']`, snapshot it, and write the new values into the cache.
  - `onError`: restore the snapshot and expose the message. This covers `api`, `network` and `invalid_response` errors (R10.9).
  - `onSettled`: invalidate `['requests']` and `['events', id]`.

**features/requests/components/**
- `RequestList`: a `<ul>`. Each item is a `<button>` with `aria-pressed` for the selected one, showing the title, `PriorityBadge`, `StatusBadge` and the assignee, or "Unassigned". It shows the empty state "No requests yet.", a loading state and an error state with the message (R11).
- `PriorityBadge` and `StatusBadge` use `shared/ui/Badge` and always show text: "Low", "Normal", "High"; "Open", "In progress", "Done" (R11.2, R21.4).
- `CreateRequestForm`: a labelled title `Input` and a priority `Select` defaulting to "Normal". It validates on submit with the shared schema. Field errors are linked through `aria-describedby` with `aria-invalid`. The form-level error is a `<p role="alert">`. It is cleared after a successful create (R12).
- `EditRequestForm`: keyed by request id, with the draft in `useState` initialised from the request. It has title, priority, status and assignee fields; an empty assignee means `null`. It sends only fields whose trimmed value differs from the current request. Save is disabled while nothing differs (R13.1, R13.2).
- `ViewingAsSelect`: a labelled `<select>` "Viewing as" with options `Alice` and `Bob`, bound to `useUiStore` (R16.2).
- `DemoBanner`: shown when `NEXT_PUBLIC_DEMO === 'true'`. Its text is "Demo mode: services are simulated in your browser". When the `DemoClient` reset the stored data on load, it also shows "Saved demo data was invalid and has been reset" in a `role="status"` element (R18.2, R18.8). After the first failed save, it shows "Changes can't be saved in this browser and will be lost on refresh." in a `role="status"` element (R18.11).

**features/history/**
- `useEvents(requestId)`: `useQuery(['events', requestId])`, enabled only when a request is selected.
- `useUndo()`: not optimistic. On success it invalidates `['requests']` and `['events', id]`. On error it exposes the message; on `invalid_response` it also invalidates `['requests']` (R15.2-R15.4, R10.13).
- `canUndo(events)`: pure. True when some `request.updated` event's id is not in the set of `undoes` values. It mirrors the server rule, but the server stays the authority (R15.1, R15.5).
- `formatChanges(changes)`: pure. Produces text like "priority: High, assignee: Unassigned" from the new values only (R14.2).
- `HistoryPanel`: an `<ol>` in `seq` order. Each item shows the actor, a verb ("created", "updated" or "undid a change"), `formatChanges`, and `<time dateTime={at}>` with the local date and time. It shows loading and error states. All text is rendered as React text (R14).
- `UndoButton`: a `<button>` "Undo last change", disabled while events are loading or `canUndo` is false. It sends `actor` from `viewingAs` and shows errors in `role="alert"`.

**shared/ui/** `Button`, `Input` (label, error and the `aria-describedby` wiring), `Select` and `Badge`. Each has a visible focus style and colours chosen for at least 4.5:1 contrast (R21).

### 2.5 Demo mode

- **Storage.** One key, `request-tracker:demo:events`, holds the event array as JSON. All demo keys share the prefix `request-tracker:demo:`.
- **Load.** This happens once, in the constructor.
  - If storage is unavailable (`localStorage` access throws or is undefined), the client starts empty and keeps data in memory only (R18.9). Every change then counts as a failed save, as described under **Failed save** below (R18.11).
  - If the key is missing, the client starts empty.
  - Otherwise it parses the JSON, validates it as `Event[]` with the strict schema, and checks that `seq` runs 1, 2, 3 and so on with no gaps. Any failure removes every key with the demo prefix (and no other keys), starts empty and sets `resetOnLoad = true` (R18.6, R18.8).
- **Operations.** Each call runs the engine, then saves the full event array. Errors are thrown as `TrackerError('api')` with the same status, code and message as `history` (R18.4).
- **Failed save.** If saving throws, or storage was unavailable at load, the operation still succeeds and the data stays in memory until the page is refreshed. `DemoClient` notifies listeners registered with `onSaveFailed(listener)` on the first failure only, so the notice appears once per session (R18.11). Like `resetOnLoad`, this is not part of `TrackerClient`.
- **Reset notice.** `resetOnLoad` is a property of `DemoClient`, not of `TrackerClient`, so the interface stays as `SPEC.md` defines it. `createTrackerClient` returns it with the client, and `DemoBanner` reads it.
- **Deploy (task 1.18).** `.github/workflows/pages.yml` runs on push to `main`. A build job checks out the repo, sets up Node 24, runs `npm ci`, builds `web` with `NEXT_PUBLIC_DEMO=true` and uploads `web/out` with `actions/upload-pages-artifact`. A deploy job then runs `actions/deploy-pages`. Permissions are `contents: read`, `pages: write` and `id-token: write` (R19.3, R19.4).

### 2.6 Error handling

**history.** Every non-2xx response is `{ error: { code, message } }` with a fixed message per code. No zod issue text, stack trace or file path is sent (R6.1, R6.6).

| Cause | Status | `code` | `message` |
|---|---|---|---|
| zod failure, malformed JSON, no-op edit | 400 | `invalid_request` | "The request is invalid." |
| `Authorization` header on `PATCH` | 401 | `unauthorized` | "Unauthorized." |
| `NotFoundError` | 404 | `not_found` | "Request not found." |
| unmatched route or unsupported method | 404 | `not_found` | "Not found." The requested path is never included |
| `NothingToUndoError` | 409 | `nothing_to_undo` | "There is nothing to undo." |
| body over 10 KB | 413 | `payload_too_large` | "The request body is too large." |
| rate limit | 429 | `rate_limited` | "Too many changes. Try again in a minute." |
| anything else | 500 | `internal_error` | "Something went wrong." No stack trace, file path or error text |

Unexpected errors are logged with their stack on the server only. Request bodies are never logged.

**web.**
- `api` errors show `history`'s message.
- `network` and `invalid_response` errors show the generic message "Something went wrong. Please try again."
- Forms validate before sending, so the field messages ("Title is required.", "Title must be 200 characters or fewer.", "Assignee must be 50 characters or fewer.") normally prevent a 400.

**Startup.** `history` exits with code 1 if `WEB_ORIGIN` is missing or the event log has a corrupt line.

### 2.7 Trust boundaries

| Boundary | Untrusted input | Control |
|---|---|---|
| Browser to `history` | Every body, path parameter and header | Strict zod schemas, actor allowlist, 10 KB limit, rate limit, CORS to `WEB_ORIGIN`, helmet, `Authorization` rejected on `PATCH` (R6-R8) |
| Disk to `history` | Event log lines | Parsed and schema-checked at startup. A corrupt line stops startup (R4.5, R4.6) |
| `history` to `web` | Every response body | zod at `HttpClient`. Failures become `invalid_response` (R10.3, R10.9) |
| `localStorage` to `web` | Stored demo events | zod and the `seq` check at `DemoClient` load. Failures reset the data (R18.6, R18.8) |
| User text to the DOM | Titles, assignees | Rendered as React text only, no `dangerouslySetInnerHTML` (R14.3) |
| URL parameters | none | Part 1 reads no URL parameters |

There is no login and no TLS, and demo mode gives no security guarantees. The README states this (R20.2).

### 2.8 Packages

All are listed in `SPEC.md` section 15 or are allowed companions. Exact versions are checked when installing.

| Package | Dependencies | Dev dependencies |
|---|---|---|
| `services/history` | `express`, `helmet`, `cors`, `express-rate-limit`, `zod` | `typescript`, `tsx`, `vitest`, `@vitest/coverage-v8`, `supertest`, `@types/express`, `@types/cors`, `@types/supertest`, `@types/node` |
| `web` | `next`, `react`, `react-dom`, `@tanstack/react-query`, `zustand`, `zod` | `typescript`, `vitest`, `@vitest/coverage-v8`, `@vitejs/plugin-react`, `jsdom`, `@testing-library/react`, `@testing-library/user-event`, `@testing-library/jest-dom`, `@types/react`, `@types/react-dom`, `@types/node` |

`@testing-library/user-event` and `@testing-library/jest-dom` are standard companions of React Testing Library. They will be listed in the PR that adds them, as `SPEC.md` section 14 requires.

### 2.9 Testing approach

- `history` tests live in `services/history/tests/`. Domain tests are plain unit tests. API tests use `supertest` against `createApp` with a fresh temp folder from `fs.mkdtemp`, a fixed clock and a counter-based UUID generator.
- `web` component tests sit next to the component and use jsdom, RTL and `user-event`, querying by role or label. They render with a `TrackerClient` from the test fake and a fresh `QueryClient` with retries off.
- No fixed sleeps. Optimistic-update tests hold the client call open with a deferred promise.
- Tests about invalid responses assert the generic message and the rollback, not console output (R10.14).
- Every test name starts with its ID from section 4 below.
- Coverage is run with `@vitest/coverage-v8` per package and reported per area at the end of Part 1 (R22.7).
- At the end of Part 1, `npm audit` is run in each package and the results are reported, without upgrading anything (R22.8).

### 2.10 Verification for tasks without tests

| Task | Verification |
|---|---|
| 1.1 | `npm install` at the root succeeds. `git check-ignore` confirms `.env`, `web/.env` and `services/history/data/events.jsonl` are ignored. Each `.env.example` has placeholders only |
| 1.18 | `NEXT_PUBLIC_DEMO=true npm run build -w web` succeeds, and `web/out/index.html` references assets under `/request-tracker/`. After merge, the Actions run succeeds and the Pages URL loads. The user sets the Pages source |
| 1.19 | Follow the README steps from a fresh clone: copy each `.env.example` to `.env`, then start `history` and `web` |

## 3. Functional test specs

These describe what the user experiences. Rows with a task are covered by component tests. Rows marked "User check" are confirmed by the user on the live link and are never ticked by an agent.

| ID | Scenario | Given | When | Then | Task |
|---|---|---|---|---|---|
| F-1.1 | Undo an edit | A request's priority was changed to high | I click Undo | Priority returns to its previous value | 1.15 |
| F-1.2 | Empty tracker | No requests exist | I open the app | I see "No requests yet." | 1.11 |
| F-1.3 | See requests | Requests exist | I open the app | Each shows its title, priority and status as text, and its assignee or "Unassigned" | 1.11 |
| F-1.4 | List fails to load | `history` is unreachable | I open the app | I see "Something went wrong. Please try again." | 1.11 |
| F-1.5 | Create a request | I am viewing as Alice | I enter a title and submit without choosing a priority | The request appears with priority "Normal" and status "Open" | 1.12 |
| F-1.6 | Create without a title | The title field is blank or only spaces | I submit | I see "Title is required." next to the title field, and nothing is created | 1.12 |
| F-1.7 | Create when the service fails | `history` rejects the create | I submit a valid form | I see an error message | 1.12 |
| F-1.8 | Edit straight away | A request is selected | I change its priority and save | The list shows the new priority before the server replies | 1.13 |
| F-1.9 | Edit is rejected | `history` rejects the edit | I save a change | The list goes back to the previous value and I see an error | 1.13 |
| F-1.10 | Nothing to save | I opened the edit form and changed nothing | I look at Save | Save is disabled | 1.13 |
| F-1.11 | See history | A request was created by Alice and edited by Bob | I select it | The history panel lists both events in order, with who, what changed and when | 1.14 |
| F-1.12 | Nothing to undo | A request has only been created | I select it | Undo is disabled | 1.15 |
| F-1.13 | Two undos | A request was edited twice | I click Undo twice | Both edits are reversed, most recent first | 1.15 |
| F-1.14 | Undo already taken | Another user undid the last change, and my page has not refreshed | I click Undo | I see "There is nothing to undo." | 1.15 |
| F-1.15 | Act as Bob | I choose Bob in "Viewing as" | I edit a request | The history panel shows the edit by Bob | 1.16 |
| F-1.16 | Viewing as resets | I chose Bob | I refresh the page | "Viewing as" shows Alice | 1.16 |
| F-1.17 | Demo banner | The app is built in demo mode | I open it | I see "Demo mode: services are simulated in your browser" | 1.17 |
| F-1.18 | Demo data survives refresh | I created and edited requests in demo mode | I refresh | The same requests and history are shown | 1.17 |
| F-1.19 | Invalid demo data | The saved demo data is invalid | I open the demo | I see "Saved demo data was invalid and has been reset" and an empty list | 1.17 |
| F-1.24 | Demo can't save | The browser refuses to save demo data after the page has loaded | I create and edit requests | The changes appear, and I see "Changes can't be saved in this browser and will be lost on refresh." once | 1.17 |
| F-1.25 | Demo with no storage | The browser blocks `localStorage` from the start | I open the demo and make two changes | The demo starts empty, both changes appear, and I see "Changes can't be saved in this browser and will be lost on refresh." once, after the first change | 1.17 |
| F-1.26 | Edit form after Undo | I saved the title "Fix login now" and then clicked Undo | I look at the edit form | The Title shows "Fix login" and Save is disabled | 1.15 |
| F-1.27 | Edit form when the history reply comes before the list reply | I saved the title "Fix login now", and clicked Undo | The history reply arrives before the list reply, and then the list reply arrives | The Title shows "Fix login" and Save is disabled | 1.15 |
| F-1.20 | Keyboard only | I use only the keyboard | I create, edit and undo | Every step works, and focus is always visible | 1.15 |
| F-1.21 | Live link works | The demo is deployed | I create, edit and undo on the live link | Each action works | User check |
| F-1.22 | Live link on a phone | A phone, or a 375 px wide window | I use the live link | Everything can be read and used | User check |
| F-1.23 | Clean console | A computer is available | I use the live link | No errors appear in the browser console | User check |

## 4. Technical test specs

Levels: Unit (one module), API (`history` over HTTP with `supertest`), Component (React with RTL), Contract (shared suite run against both clients).

| ID | Level | Component | Case | Expected | Task |
|---|---|---|---|---|---|
| T-1.1 | Unit | history test setup | A trivial test | Passes under strict TypeScript | 1.2 |
| T-1.2 | Unit | reducer | Empty event log | Returns no requests | 1.3 |
| T-1.3 | Unit | reducer | One `request.created` | One request with `id` = `requestId` and fields from `changes` | 1.4 |
| T-1.4 | Unit | reducer | Two creates | Requests in creation `seq` order | 1.4 |
| T-1.5 | Unit | reducer | `request.updated` with one field | Only that field changes, and other requests are untouched | 1.5 |
| T-1.6 | Unit | reducer | Any input | The input array and events are not mutated | 1.5 |
| T-1.7 | Unit | reducer | `request.undone` | Its `changes` are applied | 1.6 |
| T-1.8 | Unit | buildUndo | One update to priority | Targets that update and restores the earlier priority | 1.6 |
| T-1.9 | Unit | buildUndo | Update that changed two fields | Restores both fields | 1.6 |
| T-1.10 | Unit | buildUndo | Only a create | Returns nothing to undo | 1.6 |
| T-1.11 | Unit | buildUndo | Updates on another request only | Returns nothing to undo for this request | 1.6 |
| T-1.12 | Unit | buildUndo | Updates U1, U2, then the undo of U2 is appended | First call targets U2. Second call targets U1 and restores the values from before U1 | 1.7 |
| T-1.13 | Unit | buildUndo | Every update already undone | Returns nothing to undo | 1.7 |
| T-1.14 | Unit | buildUndo | Last update made by another actor | Targets it | 1.7 |
| T-1.15 | Unit | buildUndo | Update, undo, then a new update | Targets the new update, and the undone one is not targeted again | 1.7 |
| T-1.100 | Unit | reducer | `request.updated` for a request with no earlier `request.created` | Throws an `Error` naming the event's `seq` | 1.5 |
| T-1.101 | Unit | reducer | `request.undone` for a request with no earlier `request.created` | Throws an `Error` naming the event's `seq` | 1.6 |
| T-1.102 | Unit | buildUndo | Target update for a request with no earlier `request.created` | Throws an `Error` naming the event's `seq` | 1.6 |
| T-1.16 | Unit | JsonlEventStore | Append, then open the file again | Same events in the same order | 1.8 |
| T-1.17 | Unit | JsonlEventStore | Missing file and folder | Opens empty, and the first append creates both | 1.8 |
| T-1.18 | Unit | JsonlEventStore | Last line truncated, with no trailing newline | The line is removed, the byte count is logged without the line content, and other events load | 1.8 |
| T-1.19 | Unit | JsonlEventStore | Corrupt line before the last | `open` throws | 1.8 |
| T-1.20 | API | history restart | Create and update, then a new app on the same file | `GET /requests` and `GET /requests/:id/events` are identical | 1.8 |
| T-1.21 | API | history writes | 10 parallel `POST /requests` | `seq` values are 1-10 with no duplicates, and the file has 10 lines | 1.8 |
| T-1.22 | API | history writes | An invalid `POST` | 400, and the file is unchanged | 1.8 |
| T-1.103 | Unit | JsonlEventStore | A truncated last line was removed on open, then an append, then open again | The new event is on its own line, and both opens load the same events | 1.8 |
| T-1.104 | Unit | JsonlEventStore | Last line is complete but has no trailing newline, then an append, then open again | `open` adds a newline, the new event is on its own line, and all events load | 1.8 |
| T-1.105 | Unit | JsonlEventStore | Last line is complete, has a newline and is corrupt | `open` throws | 1.8 |
| T-1.106 | Unit | JsonlEventStore | A line is valid JSON but not a valid `Event` | `open` throws | 1.8 |
| T-1.107 | Unit | JsonlEventStore | An event refers to a request with no earlier `request.created` | `open` throws an `Error` naming the event's `seq` | 1.8 |
| T-1.23 | API | `GET /health` | Call | 200 with exactly `{ "status": "ok" }` | 1.9 |
| T-1.24 | API | `GET /requests` | Empty log | 200 `{ requests: [], lastSeq: 0 }` | 1.9 |
| T-1.25 | API | `GET /requests` | Three creates and an update | Requests in creation order, `lastSeq` = 4 | 1.9 |
| T-1.26 | API | `POST /requests` | Title only | 201 `request.created` with UUID `id`, `seq`, `at` from the clock, `actor`, and all four fields with defaults | 1.9 |
| T-1.27 | API | `POST /requests` | Title with surrounding spaces | Stored trimmed | 1.9 |
| T-1.28 | API | `POST /requests` | Title blank after trimming, or 201 characters | 400 `invalid_request` | 1.9 |
| T-1.29 | API | `PATCH /requests/:id` | Valid change | 200 `request.updated`, and `GET /requests` shows the change | 1.9 |
| T-1.30 | API | `PATCH /requests/:id` | Unknown UUID | 404 `not_found` | 1.9 |
| T-1.31 | API | `PATCH /requests/:id` | Non-UUID id | 400 `invalid_request` | 1.9 |
| T-1.32 | API | `PATCH /requests/:id` | `changes` is `{}` | 400 `invalid_request` | 1.9 |
| T-1.33 | API | `PATCH /requests/:id` | Every field equals the current value | 400 `invalid_request`, nothing appended | 1.9 |
| T-1.34 | API | `PATCH /requests/:id` | One field changed and one unchanged | 200, `changes` recorded as sent | 1.9 |
| T-1.35 | API | `PATCH /requests/:id` | `assignee` `null`, a trimmed name, or 51 characters | 200; 200 and stored trimmed; 400 | 1.9 |
| T-1.36 | API | `PATCH /requests/:id` | `Authorization` header present | 401 `unauthorized` | 1.9 |
| T-1.37 | API | `GET /requests/:id/events` | Two requests with events | Only this request's events, in `seq` order | 1.9 |
| T-1.38 | API | `GET /requests/:id/events` | Unknown UUID, then a non-UUID | 404 `not_found`, then 400 `invalid_request` | 1.9 |
| T-1.39 | API | `POST /requests/:id/undo` | After one update | 200 `request.undone` with `undoes` = the update's id, and the request is restored | 1.9 |
| T-1.40 | API | `POST /requests/:id/undo` | Only created | 409 `nothing_to_undo` | 1.9 |
| T-1.41 | API | `POST /requests/:id/undo` | Unknown UUID | 404 `not_found` | 1.9 |
| T-1.42 | API | history errors | Malformed JSON body | 400 `invalid_request` as `ApiError` JSON | 1.9 |
| T-1.43 | API | history check order | Invalid body to an unknown id | 400, not 404 | 1.9 |
| T-1.44 | API | history errors | Unmatched route | 404 `not_found` as `ApiError` | 1.9 |
| T-1.95 | API | history errors | Unsupported method (`DELETE /requests/:id`, `PUT /requests`), and an unmatched route with a distinctive path | 404 `not_found` as `ApiError`, and the message does not contain the requested path | 1.9 |
| T-1.45 | API | history validation | Unknown field in each write body and in `changes` | 400 `invalid_request` | 1.10 |
| T-1.46 | API | history validation | Body over 10 KB | 413 `payload_too_large` | 1.10 |
| T-1.47 | API | actor allowlist | `actor` is `workflow`, `Carol` or missing | 400 `invalid_request` on each write | 1.10 |
| T-1.48 | API | CORS | `Origin` = `WEB_ORIGIN`, then another origin | Allow-origin header equals `WEB_ORIGIN`, then is absent. Never `*` | 1.10 |
| T-1.49 | API | rate limit | Limit 2, then three writes | Third write 429 `rate_limited`. `GET` requests are not counted | 1.10 |
| T-1.50 | API | check order | Over the limit with an invalid body | 429, not 400 | 1.10 |
| T-1.96 | API | check order | `PATCH` with an `Authorization` header and a body over 10 KB; `PATCH` with an `Authorization` header over the rate limit; a body over 10 KB that is also invalid | 401, not 413; 429, not 401; 413, not 400 | 1.10 |
| T-1.51 | API | helmet | Any response | Has `X-Content-Type-Options: nosniff` and `Content-Security-Policy` | 1.10 |
| T-1.52 | API | history errors | Store throws an unexpected error | 500 `internal_error` with the generic message and no stack trace, file path or error text in the body. The injected logger receives the real error | 1.10 |
| T-1.53 | Unit | loadConfig | `WEB_ORIGIN` missing or empty | Throws | 1.10 |
| T-1.54 | Contract | TrackerClient `listRequests` | Empty | `{ requests: [], lastSeq: 0 }` | 1.11 |
| T-1.55 | Unit | HttpClient | 2xx body fails the schema | Throws `invalid_response` with the generic message | 1.11 |
| T-1.56 | Unit | HttpClient | `fetch` rejects | Throws `network` with the generic message | 1.11 |
| T-1.57 | Unit | HttpClient | 404 with a valid `ApiError` | Throws `api` with status, code and message | 1.11 |
| T-1.58 | Component | RequestList | Requests returned | Each shows title, priority text, status text and assignee or "Unassigned" | 1.11 |
| T-1.59 | Component | RequestList | No requests | "No requests yet." | 1.11 |
| T-1.60 | Component | RequestList | Client throws `invalid_response` | Generic error message shown | 1.11 |
| T-1.61 | Component | RequestList | Click a request | It becomes selected (`aria-pressed`) and `selectedRequestId` is set | 1.11 |
| T-1.62 | Contract | TrackerClient `createRequest` | Title only, then list | Created event with defaults, and the list contains the request | 1.12 |
| T-1.63 | Contract | TrackerClient `createRequest` | Blank title | Throws `api` 400 `invalid_request` | 1.12 |
| T-1.64 | Component | CreateRequestForm | Blank title, then 201 characters | Field error linked by `aria-describedby`, and no client call | 1.12 |
| T-1.65 | Component | CreateRequestForm | Valid submit | Client called with the title, priority `normal` and `actor` `Alice`. The list is refetched and the form clears | 1.12 |
| T-1.66 | Component | CreateRequestForm | Client throws `api` | Error shown in `role="alert"` | 1.12 |
| T-1.67 | Component | CreateRequestForm | Client throws `invalid_response` | Generic message, then `listRequests` is called again | 1.12 |
| T-1.68 | Contract | TrackerClient `updateRequest` | Valid change, unknown id, no-op | Updated event; `api` 404; `api` 400 | 1.13 |
| T-1.69 | Component | EditRequestForm | Draft equals the request, then one field changed | Save disabled, then enabled | 1.13 |
| T-1.70 | Component | EditRequestForm | Change only priority | Client called with only `priority` in `changes` and `actor` from `viewingAs` | 1.13 |
| T-1.71 | Component | EditRequestForm | Save while the client call is pending | The list shows the new value before the call resolves | 1.13 |
| T-1.72 | Component | EditRequestForm | Client throws `api` | The list shows the previous value and an error | 1.13 |
| T-1.73 | Component | EditRequestForm | Client throws `invalid_response` | The list shows the previous value and the generic message | 1.13 |
| T-1.74 | Component | page | Keyboard only: create, select, edit, undo | Each action completes using Tab, Enter and Space | 1.15 |
| T-1.75 | Contract | TrackerClient `listEvents` | After create and update; unknown id | Events in `seq` order; `api` 404 | 1.14 |
| T-1.76 | Component | HistoryPanel | Created by Alice, updated by Bob | Two items in order, each with the actor, the new values and `<time dateTime>` equal to `at` | 1.14 |
| T-1.77 | Component | HistoryPanel | Title is `<img src=x onerror=alert(1)>` | Shown as literal text, and no `img` element exists | 1.14 |
| T-1.78 | Component | HistoryPanel | Client throws | Error state shown | 1.14 |
| T-1.79 | Unit | formatChanges | Priority and a `null` assignee | "priority: High, assignee: Unassigned" | 1.14 |
| T-1.80 | Unit | canUndo | Only a create; a create and an update; an update and its undo | false; true; false | 1.15 |
| T-1.81 | Contract | TrackerClient `undo` | After two updates, undo twice, then once more | Both reversed in order, then `api` 409 `nothing_to_undo` | 1.15 |
| T-1.82 | Component | UndoButton | No update to undo | Disabled | 1.15 |
| T-1.83 | Component | UndoButton | Click while the call is pending, then it resolves | UI unchanged while pending. Afterwards, restored values in the list and the undo event in the panel | 1.15 |
| T-1.84 | Component | UndoButton | Client throws `api` 409 | "There is nothing to undo." in `role="alert"` | 1.15 |
| T-1.85 | Component | UndoButton | Client throws `invalid_response` | Generic message, then `listRequests` is called again | 1.15 |
| T-1.86 | Unit | useUiStore | New store | `viewingAs` is `Alice`, and nothing is read from or written to storage | 1.16 |
| T-1.87 | Component | ViewingAsSelect | Options, then choose Bob and create | Only Alice and Bob offered. The create is sent with `actor` `Bob` | 1.16 |
| T-1.88 | Contract | DemoClient | Full contract suite | Passes, the same as `HttpClient` | 1.17 |
| T-1.89 | Unit | DemoClient | Write, then a new `DemoClient` on the same storage | Same requests and events | 1.17 |
| T-1.90 | Unit | DemoClient | Stored value is invalid JSON, or fails the schema | All `request-tracker:demo:` keys removed, other keys kept, starts empty, `resetOnLoad` true | 1.17 |
| T-1.91 | Unit | DemoClient | Stored `seq` values 1, 2, 4 | Reset as in T-1.90 | 1.17 |
| T-1.92 | Unit | DemoClient | Storage access throws | Starts empty, `resetOnLoad` false, and operations still work | 1.17 |
| T-1.93 | Component | DemoBanner | Demo mode, with and without a reset | Banner text shown. The reset message is shown only after a reset | 1.17 |
| T-1.97 | Unit | DemoClient | Storage loads, then every save throws | Operations succeed and later reads return the new data. `onSaveFailed` listeners are called once, after the first failure only | 1.17 |
| T-1.98 | Component | DemoBanner | Two saves fail | "Changes can't be saved in this browser and will be lost on refresh." is shown once | 1.17 |
| T-1.99 | Unit | DemoClient | Storage unavailable from the start, then two changes | Starts empty. Both changes succeed and later reads return them. `onSaveFailed` listeners are called once, on the first change only | 1.17 |
| T-1.94 | Unit | createTrackerClient | `NEXT_PUBLIC_DEMO` is `true`, then unset | Returns `DemoClient`, then `HttpClient` | 1.17 |
| T-1.108 | API | history errors | `GET /requests/%E0%A4%A/events`, a path that cannot be decoded | 400 `invalid_request` as `ApiError`, and nothing is logged as an unexpected error | 1.9 |
| T-1.109 | API | history errors | `POST /requests` with `Content-Type: application/json; charset=latin1` | 400 `invalid_request` as `ApiError`, and nothing is logged as an unexpected error | 1.9 |
| T-1.110 | API | history errors | `POST /requests` with an unknown `Content-Encoding` | 400 `invalid_request` as `ApiError`, and nothing is logged as an unexpected error | 1.9 |
| T-1.111 | Component | UndoButton | Double-click while the undo is pending | One undo call and one `request.undone` event. The button is disabled until the call resolves | 1.15 |
