# Design: Part 4 Hardening

Derived from the approved `requirements.md` and `SPEC.md`. If this document and `SPEC.md` disagree, `SPEC.md` wins. Requirement references are written `R<n>.<criterion>`, for example R6.4.

## 1. Scope

### In scope
- `npm run dev` in the repo root for the four processes (task 4.1, R1).
- A `tests` workspace with a shared process harness, the integration tests for tasks 4.2-4.5, and the Playwright tests for tasks 4.7-4.12 (R2-R6, R8-R13).
- A `--data-dir` start option for `history` and `workflow`, so tests can start the real entry points on clean data (R2.4, R8.2).
- The status bar in `web` (task 4.6, R7).
- The five hardening items from `PROGRESS.md` that `requirements.md` includes, labelled H1-H5 (R15-R19, section 2.21).
- An `e2e` job in GitHub Actions that builds `web` and runs Playwright on every pull request (R8.4, R19).
- The final README (task 4.13, R14), coverage, `npm audit`, pip-audit and the reviews (R20, R21).

### Not in scope
- Every hardening item that `requirements.md` leaves out, such as the edit draft, the 401 on other `history` writes, a required `undoes`, the heartbeat and outbox parking.
- CORS on `realtime`, or any request from `web` to `realtime` other than the WebSocket (R7.10).
- Running the integration tests in GitHub Actions. They run locally before each pull request, as `SPEC.md` section 8 says, which keeps each CI run short (section 2.15).
- Browsers other than Chromium.
- End-to-end checks of demo mode. The live demo is covered by the ticked user checks F-1.21, F-2.14 and F-3.14.
- Part 3 scenarios other than F-3.13, F-3.8 and F-3.15 (R12.7).

## 2. Technical design

### 2.1 Overview

```
 npm run dev (task 4.1)                  tests workspace
 concurrently                            +------------------------------------------------+
   history   tsx src/server.ts           | support/system.ts: tokens, temp dir, spawn,    |
   realtime  tsx src/server.ts           |   wait for /health, stop                       |
   workflow  .venv python -m workflow    | integration/*.test.ts (Vitest, HTTP + ws)      |
   web       next dev                    | e2e/*.spec.ts (Playwright, Chromium)           |
                                         +---------------------+--------------------------+
                                                               | spawns, with --data-dir <tmp>
                                                               v
                     history :3001  realtime :3002  workflow :8000  web/out on :3000 (e2e only)

 GitHub Actions on pull_request:   test job (unchanged)   ||   e2e job (new, runs in parallel)
```

### 2.2 Repository layout (created only as tasks need it)

```
package.json                  # workspaces gain "tests"; scripts "dev", "dev:workflow"; devDependency concurrently
tests/
  package.json                # name "tests". Scripts: test:integration, build:e2e, test:e2e, typecheck. No "test" script
  tsconfig.json               # strict
  vitest.config.ts            # integration only
  playwright.config.ts
  support/
    system.ts                 # ports, tokens, temp dirs, start and stop of each service
    waitFor.ts                # polls a condition with a time limit
  integration/
    startup.test.ts           # H1
    live.test.ts              # 4.2
    automation.test.ts        # 4.3, 4.4
    tokens.test.ts            # 4.5
  e2e/
    fixtures.ts               # worker-scoped system fixture
    page.ts                   # helpers that find the forms, the list and the history panel
    core.spec.ts              # 4.8
    live.spec.ts              # 4.9
    automation.spec.ts        # 4.10
    workflow-down.spec.ts     # 4.11
    accessibility.spec.ts     # 4.12
    layout.spec.ts            # 4.12
services/history/src/config/parseArgs.ts
services/workflow/src/workflow/config/args.py
web/src/features/health/      # status bar feature (section 2.8)
```

The `tests` package has no `test` script, so the existing CI step `npm test --workspaces --if-present` does not run integration tests in the `test` job. The CI step `npm run typecheck --workspaces --if-present` does type check it.

`.gitignore` adds `tests/playwright-report/`, `tests/test-results/` and `tests/e2e-report.json`. Task 4.12 also adds `tests/layout-screenshots/`. `web/out` is already ignored.

### 2.3 `npm run dev` (task 4.1)

Root `package.json`:

```json
"scripts": {
  "dev": "concurrently --names history,realtime,workflow,web \"npm run dev -w history\" \"npm run dev -w realtime\" \"npm run dev:workflow\" \"npm run dev -w web\"",
  "dev:workflow": "cd services/workflow && if [ ! -x .venv/bin/python ]; then echo 'workflow: services/workflow/.venv is missing. Do the workflow setup step in the README first.' >&2; exit 1; fi && PYTHONPATH=src .venv/bin/python -m workflow"
}
```

- Each package's existing `dev` script reads its own `.env`. `workflow` reads `services/workflow/.env` itself (R1.3).
- `web` runs `next dev`, and `web/.env` sets `NEXT_PUBLIC_DEMO=false` (R1.4).
- `npm run dev` expects `services/workflow/.venv` to exist, as the README setup already describes. It does not create it. If it is missing, `workflow` prints the one line above, naming the setup step, and exits 1. The other three keep running.
- When one process exits, the others keep running and its output stays visible under its name. `concurrently` does this by default, so no flag is set. With H1, a process whose port is taken exits with code 1 and says why.
- The README's demo step 8, stopping `workflow`, needs `workflow` in its own terminal. The README keeps the per-service commands for that.

### 2.4 `--data-dir` for `history` and `workflow` (task 4.2)

The data paths are resolved from each package folder, and `SPEC.md` section 5 says they are passed to the app factory and not read from environment variables. The tests need clean data without touching a developer's files (R2.4, R8.2). So each entry point takes one optional argument and passes the paths to the factory:

- `history`: `tsx src/server.ts --data-dir <dir>` uses `<dir>/events.jsonl` and `<dir>/delivered.jsonl`. `parseArgs(argv)` in `config/parseArgs.ts` uses `node:util` `parseArgs` in strict mode. It returns `{}` with no arguments, or `{ dataFile, deliveredFile }`.
- `workflow`: `python -m workflow --data-dir <dir>` uses `<dir>/runs.sqlite3`. `parse_args(argv)` in `config/args.py` uses `argparse`.
- In both, the directory must be an absolute path to an existing directory. A relative path, a missing directory or an unknown argument stops startup with exit code 1 and a message that names `--data-dir`. Without the argument, the default files are used as today.
- `realtime` stores nothing and gets no argument.

The value comes from whoever starts the process, never from a request, so section 7's rule on paths from user input is kept. It is a command-line argument only, never an environment variable, and the defaults do not change. A separate pull request adds one sentence saying so to `SPEC.md` section 5 (Configuration), and B12 starts after it is merged.

### 2.5 Test harness (`tests/support/`)

`system.ts`:

```ts
export const PORTS = { web: 3000, history: 3001, realtime: 3002, workflow: 8000 } as const
export const WEB_ORIGIN = 'http://127.0.0.1:3000'

export type Tokens = { historyToRealtime: string; historyToWorkflow: string; workflowToHistory: string }
export function generateTokens(): Tokens          // randomBytes(32).toString('hex') each: 64 characters, distinct

export interface ServiceProcess {
  stop(): Promise<void>                           // SIGTERM, then SIGKILL after 5 s
  readonly exitCode: Promise<number | null>
  output(): string                                // captured stdout and stderr
}

export function startHistory(opts: { tokens: Tokens; dataDir: string }): Promise<ServiceProcess>
export function startRealtime(opts: { tokens: Tokens }): Promise<ServiceProcess>
export function startWorkflow(opts: { tokens: Tokens; dataDir: string }): Promise<ServiceProcess>
export function startSystem(): Promise<System>    // temp dir, tokens, all three services
export type System = {
  tokens: Tokens
  stopWorkflow(): Promise<void>
  startWorkflow(): Promise<void>                  // same data dir, so runs resume
  stop(): Promise<void>                           // stops every process, removes the temp dir
}
```

- Each service is the real entry point: `node_modules/.bin/tsx src/server.ts` for `history` and `realtime`, and `.venv/bin/python -m workflow` with `PYTHONPATH=src` for `workflow`. Tests never import service code (R2.2).
- The child environment holds only `PATH` and the variables the service needs, with the generated tokens and `WEB_ORIGIN`. No `.env` file is passed to the Node services. `workflow` merges its `.env` file under the environment, and the environment wins, so a developer's `.env` cannot replace a test token.
- Before starting a service, `assertPortFree(port)` fails the run if something already answers on that port, such as a running `npm run dev`. This stops a test from reaching an old process.
- A start waits until `GET /health` returns 200, polling every 100 ms for up to 15 s. If the child exits first, the start fails with the child's output. Services never log tokens, so the output is safe to show (R2.3, R8.6).
- `startSystem` creates the temp dir with `mkdtemp` under `os.tmpdir()`, with `history/` and `workflow/` inside it (R2.4).
- `stop()` runs in `afterAll` and in the Playwright fixture teardown, so processes stop when a test fails (R2.5).

`waitFor(check, { timeoutMs, intervalMs = 100 })` calls `check` until it returns a value or the time is up. It replaces fixed sleeps (R2.6).

### 2.6 Integration tests (tasks 4.2-4.5)

`tests/vitest.config.ts`: `include: ['integration/**/*.test.ts']`, `fileParallelism: false` (the ports are fixed), `testTimeout: 30_000`, `hookTimeout: 30_000`. Each file calls `startSystem()` in `beforeAll` and `stop()` in `afterAll`, so each file has fresh data and a fresh rate limit.

- **4.2** (`live.test.ts`): a `ws` client connects to `ws://127.0.0.1:3002/ws` with `origin: WEB_ORIGIN` and waits for `open`. The test posts `{ title, priority: 'normal', actor: 'Alice' }` to `POST /requests`. The first message the client receives equals the 201 body (R3).
- **4.3** (`automation.test.ts`): the test creates a `high` request and waits up to 10 s for `GET /requests/:id/events` to contain a `request.updated` event with `actor: 'workflow'` and `changes: { assignee: 'on-call' }`. `GET /runs` then has a run for the creation event with status `succeeded` (R4).
- **4.4** (`automation.test.ts`): `stopWorkflow()`, create a `high` request (201), `startWorkflow()`, then wait up to 20 s for the assignment. The outbox retries every 5 s (R5).
- **4.5** (`tokens.test.ts`), each case in its own test (R6):

| Endpoint | No token | Wrong token | Other tokens | Proof that nothing changed |
|---|---|---|---|---|
| `realtime` `POST /publish` with a valid `Event` | 401 | 401 | `historyToWorkflow`, `workflowToHistory`: 401 | A `ws` client is connected. After the rejected calls, the test publishes a sentinel event with the right token. The first message the client receives is the sentinel |
| `workflow` `POST /events` with a valid `request.created` | 401 | 401 | `historyToRealtime`, `workflowToHistory`: 401 | `GET /runs` has no run for the posted event id |
| `history` `PATCH /requests/:id` with `{ changes: { assignee: 'on-call' } }` on a `high` request | 400 `invalid_request` (no `actor`) | 401 | `historyToRealtime`, `historyToWorkflow`: 401 | `GET /requests/:id/events` still holds only the creation event |

The wrong token is a fresh 64-character random value. Every rejection body is checked as an `ApiError` with the expected `code`.

### 2.7 Services fail visibly at startup (H1)

- `history` `server.ts`: Express 5 calls the `app.listen` callback with an error when listening fails. Today the callback ignores it and logs "listening". The callback becomes `(error) => error ? fail(error) : console.log(...)`, where `fail` logs `history failed to start: <message>` and exits 1, as the existing `catch` does (R15.1, R15.2).
- `realtime` already handles the server `error` event with `fail`, so it does not change. Its test confirms the behavior and is expected to pass at once.
- `workflow` runs Uvicorn, which logs the bind error and then exits with its own startup failure code, 3, not 1. `__main__.py` therefore catches the `SystemExit` from `uvicorn.run` only when its code is 3 (`uvicorn.config.STARTUP_FAILURE`) and exits 1 (R15.1). It logs nothing more, because Uvicorn has already logged the error. Any other exit code and any exception pass through unchanged, and a clean shutdown still exits 0. T-4.53 to T-4.55 test this mapping with a fake `uvicorn.run`.
- `tests/integration/startup.test.ts` holds each port with a `net` server, starts the service with valid generated tokens and a temp `--data-dir`, and expects exit code 1 within 10 s. The output contains the bind error, does not contain "listening" or "Uvicorn running", and contains no token (R15.3).

### 2.8 Status bar (task 4.6)

**Feature `web/src/features/health/`:**

```ts
// api/HealthClient.ts
export interface HealthClient { isUp(): Promise<boolean> }   // never throws
export const healthSchema = z.strictObject({ status: z.literal('ok') })

// api/HttpHealthClient.ts
new HttpHealthClient(baseUrl, fetchFn)   // GET <baseUrl>/health. true only for 200 with a body that passes healthSchema

// api/createHealthClients.ts
export type HealthClients = { history: HealthClient; workflow: HealthClient }
export function createHealthClients(): HealthClients | null  // null in demo mode

export type ServiceState = 'checking' | 'up' | 'down'

// hooks/useServiceHealth.ts
useServiceHealth(name: 'history' | 'workflow'): ServiceState
// useQuery({ queryKey: ['health', name], queryFn: () => clients[name].isUp(), retry: false,
//            refetchInterval: 5000, enabled: clients !== null })
// 'checking' until the first answer. Then 'up' when data === true, and 'down' otherwise

// components/StatusBar.tsx
StatusBar({ realtime }: { realtime: ServiceState })
```

- `HttpHealthClient` sends no headers and no token. A network error, a non-200 answer, a body that is not JSON or a body that fails `healthSchema` gives `false` (R7.2). It reads the URLs from `NEXT_PUBLIC_HISTORY_URL` and `NEXT_PUBLIC_WORKFLOW_URL` (R7.6). Both services already send CORS headers for `WEB_ORIGIN` on every route.
- `HttpHealthClient` aborts the request after 2 seconds with an `AbortController` and gives `false`, so a service that never answers shows as down and not with its last state (R7.11). The abort covers reading the body, and the timer is cleared when the call ends. The user approved the 2 seconds after the senior review found that a hung service kept its last state.
- Health status is server state in TanStack Query under `['health', name]`. Nothing is copied into Zustand or `useState` (R7.4). TanStack Query does not poll in background tabs by default.
- The interval is 5 seconds. A stopped service shows as down within about 5 seconds, and the cost is two small requests per window every 5 seconds.
- `StatusBar` renders `<section aria-label="Service status">` with a list of three `Badge`s whose text is `history: checking`, `history: up`, `realtime: down` and so on. There are three states, each shown as text. Tone `neutral` for checking, `success` for up and `danger` for down, with the text always present (R7.3). It renders nothing when `createHealthClients()` returned `null`, because no service runs in demo mode and the demo banner already says so.
- `Providers` creates the clients once and wraps the app in `HealthClientsProvider`. `page.tsx` renders `<StatusBar realtime={useLiveConnection()} />` in the header. Components get health only through `useServiceHealth` (R7.5).
- The status bar is a separate query, and no other query or form depends on it, so a down service changes nothing else on the page (R7.7).

**`realtime` status (R7.9, R7.10).** It comes from the WebSocket that `web` already opens. `useLiveEvents`, `LiveEventHandlers` and their existing tests do not change.

```ts
// features/realtime/api/LiveConnection.ts
export type ConnectionState = 'checking' | 'up' | 'down'
export interface LiveConnection {
  getConnection(): ConnectionState
  subscribeConnection(listener: () => void): () => void
}
```

- `WebSocketSource` also implements `LiveConnection`. Its state starts as `checking`, becomes `up` in `socket.onopen` and `down` in `socket.onclose` or when `createSocket` throws, each only while the subscription is active. Listeners are told after each change. Reconnect behavior does not change.
- `BroadcastChannelSource` does not implement it. It is only used in demo mode, where the status bar is hidden.
- `useLiveConnection()` in the realtime feature reads the source from `LiveEventSourceProvider`. If the source implements `LiveConnection`, it returns `useSyncExternalStore(subscribeConnection, getConnection, () => 'checking')`. Otherwise it returns `'checking'`. The state lives in the socket's owner, not in Zustand or `useState`.
- The realtime feature's `index.ts` exports `useLiveConnection`. `page.tsx` passes its value to `StatusBar`. The health feature never imports the realtime feature, and no new request goes to `realtime`.

### 2.9 Event log integrity (H2)

**Failed append (R16.1, R16.2).** `JsonlEventStore` keeps `size`, the byte length of the file after `open`, and adds each appended line's byte length after a successful write. `open(path, logger, files = nodeFiles)` takes `files: { appendFile, truncate }`, so tests can make a write fail part way.
`createApp` takes the same optional `files` in its options and passes it to `open`. It is a test seam for the API tests T-4.32 and T-4.49, which make a write fail through HTTP. Without it the real file operations are used, so the default does not change.

```
append(event):
  if broken: throw eventLogUnavailable()          // ApiError 500 internal_error, generic message. The file is not touched
  try appendFile(line)
  catch error:
    try truncate(path, size)
    catch: broken = true; logger.error('Restoring the event log failed. Writes are refused until history restarts.')
    throw error                                   // 500 internal_error through the existing error handler
  size += byteLength(line); events.push(event)
```

- If the truncate also fails, the store refuses later writes rather than write after a partial line. After a restart, the existing rule removes a truncated last line, so the log loads (section 4 rule 6, fail closed).
- After a failed rollback, every write returns 500 `internal_error` with the generic body. The failure is logged once, when the rollback fails. `eventLogUnavailable()` is a known `ApiError`, so the error handler does not log each refused write again.
- Reads keep working, because they come from the in-memory events, which never include the failed event.
- `TrackerService` publishes and records for delivery only after `append` resolves, so a failed append is never published or delivered. A unit test with a failing `EventWriter` checks this (R16.2).
- The delivered-events file is not changed. `JsonlDeliveredLog` already skips unreadable lines, so a partial line there never blocks startup.

**Load checks (R16.3-R16.5).** `eventSchema` becomes a union on `type`:

| `type` | `changes` | `undoes` |
|---|---|---|
| `request.created` | All four fields required | Not allowed |
| `request.updated` | Partial, as today | Not allowed |
| `request.undone` | Partial, as today | Optional, as in the contract |

- `title` must equal its trimmed value and be 1-200 characters. `assignee` must be `null`, or equal its trimmed value and be 1-50 characters.
- `open` checks that each readable line's `seq` equals the number of events read so far plus one. Otherwise it throws `Event log line N is corrupt.`, the existing message, which never includes the line's content.
- A line that fails the schema is unreadable, as today. The existing rules for the last line do not change: an unreadable last line with no newline is removed and logged, and a complete last line with no newline gets one (R16.4). Any proper prefix of a JSON object is not valid JSON, so a truncated line is always unreadable.

### 2.10 Publishing to realtime follows no redirect (H3)

`HttpEventPublisher.send` adds `redirect: 'error'` to its `fetch` options. A 3xx makes `fetch` reject, and the existing `catch` logs `Publishing event seq N to realtime failed: TypeError.`, with no token or headers (R17.1, R17.2). `publish` does not wait for the call, so the write keeps its status and body (R17.3).

### 2.11 Health check open to any caller (H4)

In `createApp.ts`, `app.get('/health', ...)` moves above the middleware that identifies the caller, right after `cors`. Express then matches `/HEALTH` and `/health/` to the handler before any token check, with its own matching rules, so no path string is compared by hand. The `GET /health` exemption in the caller middleware is removed, because no health request reaches it (R18.1). A workflow token on any other endpoint except `PATCH /requests/:id` still gets 403 (R18.2). Writes only are rate limited, so the move does not change rate limiting.

### 2.12 End-to-end setup (task 4.7)

`tests/playwright.config.ts`:

```ts
export default defineConfig({
  testDir: './e2e',
  workers: 1,                    // one set of services on fixed ports, and 4.11 stops workflow
  fullyParallel: false,
  retries: 0,                    // a flaky test fails instead of passing on retry
  forbidOnly: !!process.env.CI,
  timeout: 30_000,
  reporter: process.env.CI
    ? [['github'], ['list'], ['json', { outputFile: 'e2e-report.json' }], ['html', { open: 'never' }]]
    : 'list',
  use: { baseURL: 'http://127.0.0.1:3000', trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'python3 -m http.server 3000 --bind 127.0.0.1 --directory ../web/out',
    url: 'http://127.0.0.1:3000',
    reuseExistingServer: false,
    timeout: 15_000,
  },
})
```

- **`web` under test** is the static export, the same kind of build that GitHub Pages serves, with demo mode off. Python's built-in `http.server` serves `web/out`, so no package is added. Python is already installed for `workflow`.
- **Build** (`npm run build:e2e -w tests`): `NEXT_PUBLIC_DEMO=false NEXT_PUBLIC_HISTORY_URL=http://127.0.0.1:3001 NEXT_PUBLIC_REALTIME_URL=ws://127.0.0.1:3002 NEXT_PUBLIC_WORKFLOW_URL=http://127.0.0.1:8000 npm run build -w web`. Variables set in the environment win over `web/.env`, so a developer's `.env` does not change the build.
- **Services** start in a worker-scoped, automatic fixture in `e2e/fixtures.ts`: `startSystem()` before the first test and `stop()` after the last. Tokens are generated in the fixture and never reach the browser or the build (R8.2, R8.6). Tests use `system.stopWorkflow()` and `system.startWorkflow()` (R12.1).
- **No mocks**: no `page.route`, and no test double anywhere in the end-to-end tests (R8.3).
- **Waits**: only web-first assertions such as `expect(locator).toHaveText(...)`, with a longer `timeout` where a service step takes time. No `waitForTimeout` (R8.7).
- **Isolation**: all tests share one event log. Each test creates its own requests with a unique title, `E2E <short test name> <8 random hex characters>`, and finds them by that title. No test depends on another test's data or on the run order.
- **Locators** use roles and labels. Both forms have a "Title" field, so helpers in `e2e/page.ts` scope by form name: `getByRole('form', { name: 'New request' })` and `getByRole('form', { name: 'Edit request' })`. A request is the list `button` whose name contains its title.
- **Rate limit**: the whole run makes about 20 writes from 127.0.0.1, including the `workflow` calls, which is under the 60 per minute that `history` allows.

### 2.13 End-to-end flows (tasks 4.8-4.11)

| Test | Steps |
|---|---|
| 4.8 `core.spec.ts` | Create a normal request. It appears in the list. Select it, set priority to High and save. The list shows High. The history panel lists "Alice" for the creation and the edit. Click "Undo last change". The list shows Normal again (R9) |
| 4.9 `live.spec.ts` | Open two contexts, A and B, each on `/`, and wait until each status bar shows `realtime: up`. Create in A: B shows it. Edit the title in A: B shows the new title. Undo in A: B shows the old title. B never reloads (R10, F-2.13) |
| 4.10 `automation.spec.ts` | Create a High request. Within 15 s its list item shows `on-call`, with no other action (R11, F-3.13) |
| 4.11 `workflow-down.spec.ts` | `stopWorkflow()`, then open `/`. "Run status unavailable" appears exactly once, and the list loads (F-3.8). Create, edit and undo a normal request: each works. Create a High request: it shows "Unassigned". `startWorkflow()`. Within 20 s the High request shows `on-call`. Within 30 s its "Automation: succeeded" appears and "Run status unavailable" is gone (F-3.15). A `finally` block starts `workflow` again if the test failed while it was stopped (R12) |

4.11 sets `test.setTimeout(90_000)`. The test stops `workflow` only for as long as the steps take, which keeps the runs-fetch backoff short.

Waiting for `realtime: up` in 4.9 uses the status bar as the signal that the WebSocket is open, so the first change is not sent before B listens.

### 2.14 Accessibility checks (task 4.12)

`accessibility.spec.ts` runs `new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()` and expects `violations` to equal `[]` (R13.2, R13.3). `web` is one page, so the main screens are its states:

| Screen | How it is reached |
|---|---|
| Request list | `/` after one request is created |
| Create form with an error | Submit the create form with an empty title |
| Selected request | Select a request, which shows the edit form, the Undo button and the history panel |
| Edit form with an error | Clear the title in the edit form and save |

On failure, the test prints each violation's rule id, impact and target selectors. If the checks find violations in the existing UI, the agent lists them in the B13 pull request and fixes only those, each with the smallest change to `web`. Nothing else in the UI changes.

To keep every push to the batch branch green, the first run of the axe checks and the layout check below happens on the throwaway draft pull request in section 2.19, before any deliberate break is pushed. The batch branch then gets the `test(e2e)` commit, the CI step and any `feat(web)` fixes in one push.

#### Layout check and screenshots (task 4.12, R13.5-R13.8)

`layout.spec.ts` has one test per width, 320, 768 and 1280 px. Each test sets the viewport with `page.setViewportSize({ width, height: 800 })`, creates one request with a unique title, and visits the four screens in the table above in the same way as `accessibility.spec.ts`, through the helpers in `e2e/page.ts`. On each screen it reads `document.documentElement.scrollWidth` and `clientWidth` with `page.evaluate`, and checks `scrollWidth <= clientWidth` with `expect.soft`, so one run reports every screen that overflows. The assertion message names the width and the screen.

On the "Selected request" screen the test saves a full-page screenshot to `layout-screenshots/layout-<width>.png`, relative to the `tests` directory where `npm run test:e2e -w tests` runs. It saves it before measuring, so a failing width still has its screenshot. Each width saves one screenshot. The path is not under `test-results`, which Playwright clears at the start of a run and which the job uploads only on failure.

- The check measures horizontal overflow only. It does not judge whether the layout matches the Part 4a rules. A person does that by looking at the screenshots.
- The screenshots show the static build on `127.0.0.1:3000` with test data, not the live link. They are evidence for the Part 4a user check F-4a.9. They do not replace it, and the agent never ticks F-4a.9. The user ticks it after looking at the screenshots (R13.8, R21.4).
- The job uploads the folder as the `layout-screenshots` artifact with `retention-days: 3` (section 2.15). Three days is enough to look at the images after the run, and short because they are only evidence for one check. If the artifact has expired, the user re-runs the `e2e` job and the run uploads it again.
- If the check finds overflow, the agent lists each screen and width in the B13 pull request and fixes only those, each with the smallest change to the `web` CSS, as for axe violations.
- No new package is needed. It uses `@playwright/test` and the `actions/upload-artifact` action that section 2.15 already adds.
- The check adds 3 writes to the run (one request per width), which keeps the total under the rate limit in section 2.12.

### 2.15 CI and run time (task 4.7, H5)

The `test` job does not change. A new `e2e` job runs in parallel with it, so a pull request waits for the slower of the two, not their sum.

```yaml
concurrency:
  group: ci-${{ github.ref }}
  cancel-in-progress: true     # a new push cancels the run it replaces

jobs:
  e2e:
    name: e2e
    runs-on: ubuntu-latest
    timeout-minutes: 10
    permissions:
      contents: read
    steps:
      - uses: actions/checkout@v7
        with:
          persist-credentials: false
      - uses: actions/setup-node@v7
        with: { node-version: 24, cache: npm }
      - run: npm ci
      - uses: actions/setup-python@v7
        with:
          python-version: '3.11'
          cache: pip
          cache-dependency-path: services/workflow/requirements.txt
      - name: Install workflow runtime dependencies
        run: |
          python -m venv services/workflow/.venv
          services/workflow/.venv/bin/pip install -r services/workflow/requirements.txt
      - name: Install Chromium
        run: npx playwright install --with-deps --only-shell chromium
        working-directory: tests
      - uses: actions/cache@<current major tag>
        with:
          path: web/.next/cache
          key: next-${{ hashFiles('package-lock.json') }}-${{ hashFiles('web/src/**') }}
          restore-keys: next-${{ hashFiles('package-lock.json') }}-
      - name: Build web
        run: npm run build:e2e -w tests
      - name: Integration tests
        run: npm run test:integration -w tests
      - name: End-to-end tests
        run: npm run test:e2e -w tests
      - name: Fail on skipped tests
        run: node -e "const s=require('./tests/e2e-report.json').stats; if (s.skipped > 0) { console.error(s.skipped + ' skipped'); process.exit(1) }"
      - uses: actions/upload-artifact@<current major tag>
        if: failure()
        with:
          name: playwright-report
          path: |
            tests/playwright-report
            tests/test-results
          retention-days: 7
      - uses: actions/upload-artifact@<current major tag>
        if: ${{ !cancelled() }}      # also on success: the screenshots are evidence (R13.7)
        with:
          name: layout-screenshots
          path: tests/layout-screenshots
          if-no-files-found: error
          retention-days: 3
```

How each choice keeps the run short:

| Choice | Effect |
|---|---|
| Separate `e2e` job, in parallel with `test` | The unit tests and the browser tests run at the same time |
| Chromium headless shell only (`--only-shell chromium`) | One small browser download. Playwright advises against caching browsers, because restoring takes about as long as downloading |
| `requirements.txt` only, not `requirements-dev.txt` | No pytest or pip-audit in this job |
| npm, pip and `.next/cache` caches | `npm ci`, `pip install` and `next build` reuse earlier work |
| One build, used for both the `next build` check and the tests | H5 costs no extra build (R19) |
| `workers: 1` with about 7 tests, each waiting on conditions | Expected test time is under 2 minutes. 4.11 is the longest, at about 30 s |
| `retries: 0` and `timeout-minutes: 10` | A failure is reported once, and a hang stops at 10 minutes |
| `concurrency` with `cancel-in-progress` | A new push stops the run it replaces |
| Integration tests run in the same job, in their own step before Playwright | Their fixed ports never overlap with the end-to-end run, and no second job repeats the install |

The expected `e2e` job time is about 4 minutes: about 1 minute for install, 1 for the browser and build, and 2 for the tests. The first B13 pull request reports the real time.

- The build step is the `next build` check on pull requests (H5). A build failure fails the job at that step (R19.2).
- A Playwright run with skipped tests still exits with code 0, so the extra step fails the job if any test is skipped (R8.5).
- Tokens exist only inside the test process and the service processes. Uploaded traces hold browser traffic only, and the browser never has a token (R8.6). The `layout-screenshots` artifact holds three images of the page with test data, so it holds no token either.
- The `layout-screenshots` upload runs after a pass or a failure but not after a cancel, and keeps the files 3 days. The `playwright-report` upload still runs only on failure, with 7 days (R13.7).
- Actions are pinned by version tag, like the rest of the file. The new `actions/cache` and `actions/upload-artifact` majors are checked when added.

### 2.16 README (task 4.13)

The README is rewritten from the current one, keeping what is still true (R14):

- **What it is**, with the demo link and demo limitations (R14.5).
- **Architecture**: a diagram of the four processes and the calls between them, the same flows as `SPEC.md` section 3, with the ports (R14.1).
- **Zero trust model**: who may call what, one token per direction, the `workflow` token's single write, validation on receipt and fail closed (R14.2).
- **Run it locally**: Python setup, copying each `.env.example`, matching token values, `npm run dev`, the status bar, and `--data-dir` (R14.4).
- **Tests**: unit tests per package, `npm run test:integration -w tests` locally, and the end-to-end tests, which run in GitHub Actions and can run locally after `npx playwright install chromium`. It says that CI does not run the integration tests yet (R14.4).
- **Known limitations**: no login, so anyone who can reach `history` can act as Alice or Bob; no TLS or mTLS; both are required before any real deployment; demo mode gives no security guarantees; and the existing demo limits (R14.3).
- **Planned**: Part 5, marked optional (R14.7).
- No WCAG compliance claim. It may say that automated axe checks run, and that they do not prove compliance (R14.6, R13.4).

### 2.17 Trust boundaries

| Boundary | Untrusted input | Control |
|---|---|---|
| `history` and `workflow` to the status bar | `GET /health` response | Strict zod `healthSchema`. Anything else shows "down" (R7.2) |
| `realtime` to the status bar | Connection open or closed | No data is read. Messages are still validated by the Part 2 `handleLiveMessage` |
| Test process to services | Generated tokens | Generated per run, passed in the child environment only, never logged, never in the browser or the build (R2.3, R8.6) |
| Operator to `history` and `workflow` | `--data-dir` | Absolute path to an existing directory, or startup stops. Never taken from a request |
| `history` to `realtime` | Redirect answers | `redirect: 'error'`. The token never follows a redirect (R17) |
| Any caller to `history` `GET /health` | Header | Handled before the caller is identified. Returns only `{ status: "ok" }` (R18) |
| Event log file to `history` | Lines on disk | Strict per-type schema and the `seq` order check at startup (R16) |

There is still no login and no TLS (R14.3).

### 2.18 Packages

| Package | Dependencies | Dev dependencies |
|---|---|---|
| root | none | `concurrently` (section 15) |
| `tests` | none | `@playwright/test`, `@axe-core/playwright` (section 15); `vitest`, `ws` (already used in the repo); `typescript`, `@types/node`, `@types/ws` (companions under section 14) |
| `history`, `realtime`, `web`, `workflow` | no change | no change |

Versions on npm at the time of writing: `@playwright/test` 1.66.1 (Apache-2.0), `@axe-core/playwright` 4.14.1 (MPL-2.0), `concurrently` 10.1.0 (MIT). They are checked again when installed, and the lockfile is committed (R20.6, R20.7).

### 2.19 Testing approach

- Unit, hook and component tests follow the Part 1-3 patterns: fake `fetch`, fake clients, Vitest fake timers, and RTL queries by role and label (R7.8).
- Integration tests use real processes and `waitFor` (section 2.6).
- End-to-end tests use real processes, the static build and Chromium (section 2.12).
- Test names start with their ID from section 3 or 4. Python names use `test_T_4_N_...` (R2.7, R8.8).
- **The sandbox cannot run Playwright.** The agent runs every other suite locally, including the integration tests, before each push. For end-to-end tests it pushes and reads the `e2e` job result. A test is reported as passing only with a link to the passing run (R8.9).
- Tasks 4.8-4.11 test behavior built in Parts 1-3, so their tests are expected to pass on the first run. `SPEC.md` allows a push only when the latest commit is green, so no red end-to-end commit is pushed to the batch branch. If one fails, the agent reports the failure, as it would for a bug, instead of changing the test.
- **Draft pull requests.** The break checks below and the B13 pull request are drafts. The `e2e` job has no condition on `github.event.pull_request.draft`, and the `pull_request` trigger keeps its default event types, so it runs on drafts.
- **Proof that 4.9 and 4.10 can fail.** For these two tasks only, the agent breaks the guarded behavior once on a throwaway branch, `e2e-break-check`, that is never merged. CI runs only on pull requests, so the branch gets a draft pull request marked "Do not merge". There are two pushes, one after the other, each waiting for its run to finish:
  1. Break the live update in `web`: `useLiveEvents` ignores every message. Expected: F-4.7 (4.9) fails. Every test that fails in the run is recorded.
  2. Undo that break, and break the rule in `workflow`: `HighPriorityHandler` returns without calling `history`. Expected: F-4.8 (4.10) fails. Every test that fails in the run is recorded.
  
  After both runs, the agent closes the draft pull request without merging and deletes the branch. The B13 pull request records the two run links, which tests failed in each, and that the branch was deleted. The tests use no fixed sleeps, so a failure comes from an assertion's time limit, not a sleep.
- The H1 test for `realtime` also protects existing behavior and is expected to pass at once. The `history` one and the `workflow` one (T-4.17) fail first, because `history` ignores the listen error and Uvicorn exits with 3.
- At the end of Part 4: coverage per area in `SPEC.md` section 8, `npm audit` in the root and in each Node package including `tests`, and `.venv/bin/pip-audit -r requirements.txt` in `services/workflow`. Nothing is upgraded (R20.2, R20.4).

### 2.20 Verification for items without tests

| Item | Verification |
|---|---|
| 4.1 `npm run dev` | With each `.env` in place, `npm run dev` prints output under the four names. `GET /health` on 3001, 3002 and 8000 returns 200, and `http://localhost:3000` loads with the status bar showing all three up. Stopping with Ctrl-C stops all four. With `services/workflow/.venv` renamed, `workflow` prints the one setup line and exits 1, and the other three keep running |
| `tests` workspace setup | `npm ci` installs it. `npm run typecheck -w tests` passes. `npm test --workspaces --if-present` does not run it |
| CI `e2e` job | The B13 pull request shows the `e2e` job passing, with its duration, and the "Build web" step running `next build`. After task 4.12, the run also lists the `layout-screenshots` artifact with three images and an expiry 3 days after the run |
| 4.13 README | Each statement is checked against behavior that exists. A fresh clone set up from the README alone reaches a running `npm run dev` |

### 2.21 Batches and hardening labels

`SPEC.md` numbers only tasks 4.1-4.13. The included hardening items get labels H1-H5 in the batch where they are built, so no `SPEC.md` task number changes.

| Batch | Order |
|---|---|
| B12 | 4.1, then the `tests` workspace and `--data-dir` with 4.2, then H1, 4.3, 4.4, 4.5, 4.6, H2, H3, H4 |
| B13 | 4.7 with the `e2e` job and H5, then 4.8, 4.9, 4.10, 4.11, 4.12, 4.13 |

| Label | Item | Requirement |
|---|---|---|
| H1 | Services fail visibly when the port is taken | R15 |
| H2 | Event log integrity | R16 |
| H3 | Publishing follows no redirect | R17 |
| H4 | Health check open to any caller | R18 |
| H5 | `next build` on pull requests | R19 |

## 3. Functional test specs

Rows with a task are covered by end-to-end, integration or component tests, or by the verification in section 2.20 when the task is marked *(no test)*. F-2.13 and F-3.13 stay user checks in the Part 2 and Part 3 `tasks.md`. Their end-to-end tests here are evidence for the user, who ticks them (R21.4). The layout check of task 4.12 (F-4.16, T-4.50 to T-4.52) and its screenshots are the same kind of evidence for the Part 4a user check F-4a.9.

| ID | Scenario | Given | When | Then | Task |
|---|---|---|---|---|---|
| F-4.1 | Start everything | Each package has its `.env` | I run `npm run dev` | All four processes start, and the app loads with every service up | 4.1 |
| F-4.2 | All services up | The four processes are running | I open the app | The status bar shows `history: up`, `realtime: up` and `workflow: up` | 4.6 |
| F-4.3 | A service goes down | The app is open | `history` or `workflow` stops | Within about 5 seconds the status bar shows it as down, and the rest of the page still works | 4.6 |
| F-4.4 | Live connection lost | The app is open | The WebSocket to `realtime` closes | The status bar shows `realtime: down`, and `realtime: up` again when it reconnects | 4.6 |
| F-4.15 | Checking at start | The app is loading | No answer or connection result has arrived yet | The status bar shows `checking` for that service, as text | 4.6 |
| F-4.5 | No status bar in the demo | Demo mode | I open the app | No status bar is shown | 4.6 |
| F-4.6 | Core flow in a browser | All services running | I create a request, raise its priority, open its history and undo | Each step shows the expected values, and the history lists Alice for both changes | 4.8 |
| F-4.7 | Two windows (F-2.13) | Two browser contexts open | I create, edit and undo in one | The other shows each change without a reload | 4.9 |
| F-4.8 | High priority assigns itself (F-3.13) | All services running | I create a high priority request | It shows `on-call` with no further action | 4.10 |
| F-4.9 | Run status unavailable (F-3.8) | `workflow` is stopped | I open the app | "Run status unavailable" is shown once, and the list works | 4.11 |
| F-4.10 | Saving with `workflow` stopped | `workflow` is stopped | I create, edit and undo, and create a high priority request | Each works, and the high priority request is unassigned | 4.11 |
| F-4.11 | Catch up and run status returns (F-3.15) | F-4.10 has happened | `workflow` starts again | The high priority request shows `on-call`, its run status appears within about 30 seconds, and "Run status unavailable" goes away, with no reload | 4.11 |
| F-4.12 | Accessibility checks | All services running | Axe checks each screen in section 2.14 | No violations are reported | 4.12 |
| F-4.16 | Layout check and screenshots (evidence for F-4a.9) | All services running | The layout check runs at 320, 768 and 1280 px on each screen in section 2.14 | `scrollWidth` is no larger than `clientWidth` on each screen. One screenshot per width is saved and uploaded as the `layout-screenshots` artifact. The user decides F-4a.9 after looking at them | 4.12 |
| F-4.13 | Port already taken | Another process holds a service's port | I start that service | It prints why it cannot start and exits, and never says it is listening | H1 |
| F-4.14 | README | A fresh clone | I follow the README | The system runs, and every statement in the README matches what I see | 4.13 |

## 4. Technical test specs

Levels: Unit (one module), API (`history` over HTTP with supertest), Hook (`renderHook`), Component (React with RTL), Integration (real processes, Vitest), E2E (Playwright).

### Start options (task 4.2)

| ID | Level | Component | Case | Expected | Task |
|---|---|---|---|---|---|
| T-4.1 | Unit | `history` `parseArgs` | No arguments | `{}`, so the default files are used | 4.2 |
| T-4.2 | Unit | `history` `parseArgs` | `--data-dir` with an absolute existing directory | `dataFile` and `deliveredFile` inside it | 4.2 |
| T-4.3 | Unit | `history` `parseArgs` | A relative path, a missing directory, a missing value, an unknown argument | Throws an error that names `--data-dir` or the argument, for each | 4.2 |
| T-4.4 | Unit | `workflow` `parse_args` | No arguments, and `--data-dir` with an absolute existing directory | The default path, and `<dir>/runs.sqlite3` | 4.2 |
| T-4.5 | Unit | `workflow` `parse_args` | A relative path, a missing directory, an unknown argument | Raises an error that names the argument, for each | 4.2 |

### Integration (tasks 4.2-4.5, H1)

| ID | Level | Component | Case | Expected | Task |
|---|---|---|---|---|---|
| T-4.6 | Integration | `history` to `realtime` | A WebSocket client with the `WEB_ORIGIN` origin is connected. A request is created | The client's first message equals the 201 body | 4.2 |
| T-4.7 | Integration | `history`, `workflow` | A high priority request is created | Within 10 s its events include `request.updated` by `workflow` with `{ assignee: "on-call" }` | 4.3 |
| T-4.8 | Integration | `workflow` `GET /runs` | After T-4.7's assignment | A `succeeded` run exists for the creation event | 4.3 |
| T-4.9 | Integration | `history` with `workflow` stopped | A high priority request is created | 201 | 4.4 |
| T-4.10 | Integration | Outbox and `workflow` restart | `workflow` starts again with the same data dir | Within 20 s the request is assigned to `on-call` | 4.4 |
| T-4.11 | Integration | `realtime` `POST /publish` | No token, a wrong token, `HISTORY_TO_WORKFLOW_TOKEN`, `WORKFLOW_TO_HISTORY_TOKEN` | 401 `unauthorized` for each. The connected client's first message is the later sentinel event | 4.5 |
| T-4.12 | Integration | `workflow` `POST /events` | No token, a wrong token, `HISTORY_TO_REALTIME_TOKEN`, `WORKFLOW_TO_HISTORY_TOKEN` | 401 `unauthorized` for each. No run for the event id | 4.5 |
| T-4.13 | Integration | `history` `PATCH` | A wrong token, `HISTORY_TO_REALTIME_TOKEN`, `HISTORY_TO_WORKFLOW_TOKEN` | 401 `unauthorized` for each. Only the creation event exists | 4.5 |
| T-4.14 | Integration | `history` `PATCH` | No token and no `actor`, body `{ changes: { assignee: "on-call" } }` | 400 `invalid_request`. Only the creation event exists | 4.5 |
| T-4.15 | Integration | `history` startup | Port 3001 is held | Exit code 1. Output has the bind error, no "listening" and no token | H1 |
| T-4.16 | Integration | `realtime` startup | Port 3002 is held | Exit code 1. Output has the bind error, no "listening" and no token | H1 |
| T-4.17 | Integration | `workflow` startup | Port 8000 is held | Exit code 1. Output has the bind error, no "Uvicorn running" and no token | H1 |
| T-4.53 | Unit | `workflow` `main` | A fake `uvicorn.run` raises `SystemExit(3)` | `main` exits with code 1 and writes nothing to stdout or stderr | H1 |
| T-4.54 | Unit | `workflow` `main` | A fake `uvicorn.run` raises `SystemExit` with code 1, 2 or 4, or a `RuntimeError` | The same exit code, or the same exception, passes through unchanged | H1 |
| T-4.55 | Unit | `workflow` `main` | A fake `uvicorn.run` returns, or raises `SystemExit(0)` | `main` returns, or exits with code 0 | H1 |

### web: status bar (task 4.6)

| ID | Level | Component | Case | Expected | Task |
|---|---|---|---|---|---|
| T-4.18 | Unit | `HttpHealthClient` | 200 `{ "status": "ok" }` | `true`. The request goes to `<base>/health`, with a trailing slash in the base removed | 4.6 |
| T-4.19 | Unit | `HttpHealthClient` | A network error, 500, a body that is not JSON, `{ "status": "down" }`, `{ "status": "ok", "extra": 1 }` | `false` for each, and nothing is thrown | 4.6 |
| T-4.20 | Unit | `createHealthClients` | Demo mode, and normal mode with both URLs | `null`, and clients for `history` and `workflow` | 4.6 |
| T-4.21 | Hook | `useServiceHealth` | The client answers `true`, then `false` (fake timers) | `'checking'` before the first answer, `'up'`, then `'down'` after the next 5-second refetch, with no retry in between | 4.6 |
| T-4.22 | Component | `StatusBar` | `history` up, `workflow` down, `realtime` `'up'` | The region "Service status" shows the texts `history: up`, `realtime: up` and `workflow: down` | 4.6 |
| T-4.23 | Component | `StatusBar` | `realtime` `'down'` | `realtime: down` | 4.6 |
| T-4.24 | Component | `StatusBar` | No health clients (demo mode) | Renders nothing | 4.6 |
| T-4.25 | Unit | `WebSocketSource` connection state | Before open, after open, after close, after a failed `createSocket` | `checking`, `up`, `down`, `down`, with listeners told after each change. Reconnect timing is unchanged, and the existing `WebSocketSource` and `useLiveEvents` tests pass unchanged | 4.6 |
| T-4.26 | Hook | `useLiveConnection` | A source with connection state that changes, and a source without it | Follows the source's state. `'checking'` for the source without it | 4.6 |
| T-4.27 | Component | `page.tsx` with failing health clients | Both health checks fail | The request list and create form work as before | 4.6 |
| T-4.48 | Component | `StatusBar` | Both health checks unanswered, `realtime` `'checking'` | `history: checking`, `realtime: checking` and `workflow: checking` | 4.6 |
| T-4.59 | Unit | `HttpHealthClient` | `fetch` never answers until its signal aborts (fake timers) | Still waiting at 1.999 seconds. `false` at 2 seconds (R7.11) | 4.6 |
| T-4.60 | Unit | `HttpHealthClient` | The service answers 200 `{ "status": "ok" }` (fake timers) | `true`, and no timer is left running (R7.11) | 4.6 |

### history: hardening (H2-H4)

| ID | Level | Component | Case | Expected | Task |
|---|---|---|---|---|---|
| T-4.28 | Unit | `JsonlEventStore.append` | The injected `appendFile` writes half a line, then throws | The file is back to its earlier length, the error is thrown, `readAll` is unchanged, and the next append succeeds | H2 |
| T-4.29 | Unit | `JsonlEventStore.append` | `appendFile` and `truncate` both fail, then two more appends | The first error is thrown. The failure is logged once, without event content. Each later append throws the `internal_error` `ApiError` without calling `appendFile` | H2 |
| T-4.30 | Unit | `JsonlEventStore.open` | After T-4.29, the store is opened again | The partial last line is removed by the existing rule, and the earlier events load | H2 |
| T-4.31 | Unit | `TrackerService` | The `EventWriter` rejects on create | The call rejects. The publisher and the outbox are not called | H2 |
| T-4.32 | API | `POST /requests` | The event log append fails | 500 `internal_error` with the generic body | H2 |
| T-4.33 | Unit | `JsonlEventStore.open` | `seq` values 1, 3; 1, 1; and a first `seq` of 2 | Throws `Event log line N is corrupt.` with the line of the wrong `seq`, for each | H2 |
| T-4.34 | Unit | `JsonlEventStore.open` | A `request.created` line missing `assignee` | Throws for that line | H2 |
| T-4.35 | Unit | `JsonlEventStore.open` | `undoes` on a `request.created` line and on a `request.updated` line | Throws for that line, for each | H2 |
| T-4.36 | Unit | `JsonlEventStore.open` | `title` of `" a"`, `""` and 201 characters; `assignee` of `"b "`, `""` and 51 characters | Throws for that line, for each | H2 |
| T-4.37 | Unit | `JsonlEventStore.open` | A valid log with a 200-character title, a 50-character assignee, a `null` assignee, and `undoes` on `request.undone` | Loads | H2 |
| T-4.38 | Unit | `JsonlEventStore.open` | A corrupt line holding a distinctive title | The error message does not contain the title | H2 |
| T-4.39 | Unit | `HttpEventPublisher` | A local server answers `/publish` with 307 to a second local server | The second server receives no request. The warning names `TypeError` and holds no token | H3 |
| T-4.40 | API | `POST /requests` | The publisher points at the redirecting server of T-4.39 | 201 with the same body as when publishing succeeds | H3 |
| T-4.41 | API | `GET /health` | The workflow token, on `/health`, `/HEALTH` and `/health/` | 200 `{ "status": "ok" }` for each | H4 |
| T-4.42 | API | `GET /requests` | The workflow token | 403 `forbidden`, as before | H4 |
| T-4.49 | API | `history` after a failed rollback | Two `POST /requests` and one `GET /requests` | Each write gets 500 `internal_error` with the generic body, and the logger has one error in total for the refused writes. `GET /requests` returns 200 with the earlier requests | H2 |
| T-4.61 | Unit | `JsonlEventStore.append` | One write succeeds, then the next fails half way | The file is cut back to the end of the first write, not to its length when opened. `readAll` is unchanged, and the next append succeeds | H2 |
| T-4.62 | Unit | `JsonlEventStore.append` | A log with a non-ASCII title is opened, a write with a non-ASCII title succeeds, then one fails half way | The file is cut back to the end of the successful write. Sizes are in bytes, not characters | H2 |
| T-4.63 | Unit | `JsonlEventStore.append` | A log with a complete last line and no final newline is opened, then a write fails half way | The file is cut back to the newline that `open` added | H2 |
| T-4.56 | Unit | `JsonlEventStore.append` | A log with a truncated last line is opened, then a write fails half way | The file is cut back to the end of the last complete line | H2 |
| T-4.57 | Unit | `JsonlEventStore.open` | An unknown field on each event type, and in the `changes` of each | Throws `Event log line N is corrupt.` for that line, for each | H2 |
| T-4.58 | Unit | `JsonlEventStore.open` | `at` that is text that is not a date, a date with no time, a month of 13, an hour of 25, a number, `null`, an empty string | Throws for that line, for each | H2 |
| T-4.64 | Unit | `JsonlEventStore.open` | An event with no `at` | Throws for that line | H2 |

The existing tests for a truncated last line, a missing final newline and a corrupt middle line keep passing unchanged (R16.4).

### End to end (tasks 4.7-4.12)

| ID | Level | Component | Case | Expected | Task |
|---|---|---|---|---|---|
| T-4.43 | E2E | Fixture | A run starts | Services answer `GET /health`. The temp data dir is removed after the last test | 4.7 |
| T-4.65 | E2E | Fixture | The fixture has started the services, before its first test | `GET /requests` on `history` returns no requests. The fixture throws if it returns any. This check is in `fixtures.ts`, not in a test | 4.7 |
| T-4.44 | E2E | Accessibility | Request list | No axe violations for the WCAG 2.0-2.2 A and AA tags | 4.12 |
| T-4.45 | E2E | Accessibility | Create form with an empty-title error | No violations | 4.12 |
| T-4.46 | E2E | Accessibility | Selected request with edit form, Undo and history | No violations | 4.12 |
| T-4.47 | E2E | Accessibility | Edit form with an empty-title error | No violations | 4.12 |
| T-4.50 | E2E | Layout | Viewport 320 px wide, on each screen in section 2.14 | `document.documentElement.scrollWidth` is no larger than `clientWidth` on each. `layout-screenshots/layout-320.png` is saved | 4.12 |
| T-4.51 | E2E | Layout | Viewport 768 px wide, on each screen in section 2.14 | The same check. `layout-screenshots/layout-768.png` is saved | 4.12 |
| T-4.52 | E2E | Layout | Viewport 1280 px wide, on each screen in section 2.14 | The same check. `layout-screenshots/layout-1280.png` is saved | 4.12 |

F-4.6 to F-4.11 are the end-to-end tests for tasks 4.8-4.11, named by their F IDs.
