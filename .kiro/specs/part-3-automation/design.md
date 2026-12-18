# Design: Part 3 Automation

Derived from the approved `requirements.md` and `SPEC.md`. If this document and `SPEC.md` disagree, `SPEC.md` wins. Requirement references are written `R<n>.<criterion>`, for example R7.13.

The 429 retry rule is in `SPEC.md` section 5 since pull request #20. The `forbidden` and `precondition_failed` error codes depend on pull request #22, which must be merged before building (R3, R7).

## 1. Scope

### In scope
- The `workflow` service: `GET /health`, `POST /events` with the service token, `GET /runs` with CORS for `WEB_ORIGIN`, the run state machine, retries, SQLite storage and resume, and the high priority rule (R1-R6, R8, R10).
- `history` identifying `workflow` by its token on `PATCH`, with 403 and 409, and refusing a valid workflow token on other endpoints (R7).
- The `history` outbox that delivers `request.created` to `workflow` until it gets 202 (R9).
- Startup checks for all three service tokens in `history`, `realtime` and `workflow` (R13).
- `web` showing run status, polling while runs are unfinished, and a mock `workflow` in demo mode (R11, R12).
- Running the `workflow` tests in the existing CI `test` job (R15.8).
- README changes, tests, coverage, `npm audit` and pip-audit (R14-R16).

### Not in scope
- `npm run dev` for all four processes, the status bar, integration tests and Playwright (Part 4).
- 401 for a wrong token on `history` endpoints other than `PATCH`. That stays with the Part 4 item (R7.10).
- Rate limiting on `workflow`. `SPEC.md` section 7 marks it n/a.
- A `Retry-After` header from `history`. Its rate limiter sends none today (`standardHeaders: false`), so `workflow` uses the normal backoff on 429. Adding the header is a `history` change outside Part 3.
- Run status in other demo tabs (R12.11).

## 2. Technical design

### 2.1 Overview

```
 web (browser)                                         workflow :8000
 +---------------------------+   GET /runs (CORS)     +------------------------------+
 | useRuns --> HttpRunsClient+----------------------->| routes: /health /events /runs|
 | RunStatus, RunStatusNotice|                        | token > size > Pydantic      |
 +---------------------------+                        | SqliteRunStore (runs.sqlite3)|
            | REST                                    | Runner + HighPriorityHandler |
            v                                         +-------------+----------------+
 history :3001                                                      |
   TrackerService.append --> JSONL event log                        |
        |            \--> publisher (Part 2, unchanged)             |
        |             \-> Outbox --POST /events, Bearer------------>+
        |                 HISTORY_TO_WORKFLOW_TOKEN                 |
        |                 every 5 s until 202                       |
        +<---- PATCH /requests/:id { changes: { assignee } } -------+
               Bearer WORKFLOW_TO_HISTORY_TOKEN
               429 > 401 > 413 > 400 > 404 > 403 > 409
```

A new high priority request flows: browser `POST /requests` > `history` appends and responds > outbox posts the event to `workflow` > `workflow` stores a `pending` run and answers 202 > the runner sets it `running` and calls `PATCH` > `history` appends a `request.updated` event by `workflow` and publishes it to `realtime` > every window shows `on-call`. `web` polls `GET /runs` to show the run status.

Demo mode has no services. `DemoRunsClient` keeps runs in memory, listens for creates from `DemoClient`, and calls `DemoClient.assignOnCall` after a fixed delay.

### 2.2 Repository layout (created only as tasks need it)

```
.gitignore                              # + services/workflow/.venv/, services/workflow/data/,
                                        #   __pycache__/, .pytest_cache/, .coverage
services/workflow/
  requirements.txt                      # pip freeze: runtime packages, all pinned
  requirements-dev.txt                  # -r requirements.txt, then pip freeze of the dev tools
  pytest.ini                            # pythonpath = src, testpaths = tests
  .env.example                          # WEB_ORIGIN, HISTORY_URL, two tokens (placeholders)
  src/workflow/
    __main__.py                         # python -m workflow: config, then uvicorn on 127.0.0.1:8000
    config/env_file.py                  # reads services/workflow/.env
    config/load_config.py
    domain/event.py                     # Pydantic models: CreatedEvent, AssignedEvent
    domain/run.py                       # Run, transition()
    domain/retry.py                     # classify(), decide()
    repositories/run_store.py           # RunStore protocol, SqliteRunStore
    services/runner.py                  # Runner, TaskScheduler
    services/handlers.py                # Handler protocol, HighPriorityHandler
    services/history_client.py          # HistoryClient protocol, HttpHistoryClient
    routes/create_app.py
    routes/auth.py
    routes/read_body.py
    routes/errors.py
  tests/
services/history/src/
  config/loadConfig.ts                  # + WORKFLOW_URL, two tokens, distinct check
  domain/errors.ts                      # + ForbiddenError, PreconditionFailedError
  routes/auth.ts                        # Bearer parsing, constant-time compare
  routes/createApp.ts                   # caller identity replaces the Part 1 PATCH check
  routes/schemas.ts                     # + workflowUpdateBody
  services/TrackerService.ts            # + updateAsWorkflow, outbox hand-off
  services/WorkflowDelivery.ts          # interface
  services/HttpWorkflowDelivery.ts
  services/Outbox.ts
  repositories/DeliveredLog.ts          # interface
  repositories/JsonlDeliveredLog.ts
services/realtime/src/config/loadConfig.ts   # unchanged
web/src/features/workflow/
  index.ts
  api/schemas.ts                        # runSchema, runListSchema
  api/RunsClient.ts                     # interface, RunsError
  api/HttpRunsClient.ts
  api/DemoRunsClient.ts
  api/createRunsClient.ts
  api/RunsClientProvider.tsx
  lib/runsRefetchInterval.ts
  hooks/useRuns.ts
  components/RunStatus.tsx
  components/RunStatusNotice.tsx
  testing/runsClientContract.ts
web/src/features/requests/
  api/engine/engine.ts                  # + assignOnCall
  api/DemoClient.ts                     # + onCreated, assignOnCall
  components/RequestList.tsx            # + optional extra content per request
```

`workflow` code sits in one top-level package, `workflow`, so its layer folders (`config`, `domain`, `services`) cannot clash with installed Python packages. Inside it, the layers match `SPEC.md` section 10 (R1.7).

### 2.3 workflow package and startup (task 3.1)

**Python and packages.** Python 3.11 or later. The runtime packages are `fastapi`, `uvicorn`, `httpx` and `pydantic`. The dev packages are `pytest`, `pytest-cov` and `pip-audit`. Async tests use the pytest plugin that ships with `anyio`, which FastAPI already depends on, so no extra package is added. Versions are checked on PyPI when installing (R1.2).

**Pinned files.** In a fresh `.venv`:
1. `pip install fastapi uvicorn httpx pydantic`, then `pip freeze > requirements.txt`.
2. `pip install pytest pytest-cov pip-audit`, then write `requirements-dev.txt` as `-r requirements.txt` followed by the `pip freeze` lines that are not already in `requirements.txt`.

Every package, including transitive dependencies, is pinned with `==`. Both files are committed (R1.9, R1.10). Setup is `python3 -m venv .venv` and `.venv/bin/pip install -r requirements-dev.txt` in `services/workflow/` (R1.11). No type checker is added (R1.12).

**Starting.** `.venv/bin/python -m workflow`, from `services/workflow/`. `__main__.py` is added in task 3.6, once the token check (3.4) and the high priority rule (3.6) exist. Until then `workflow` runs only inside tests, so no runnable `workflow` accepts unchecked events or marks high priority runs succeeded without assigning them. `__main__.py`:
1. Reads `services/workflow/.env` with `env_file.py`, if the file exists. Each line is `KEY=VALUE`. Blank lines and lines starting with `#` are skipped. Values are not unquoted or expanded. A variable already set in the real environment wins. This plays the role of `tsx --env-file=.env` in the Node packages, without adding `python-dotenv`.
2. Calls `load_config(environ)` (section 2.5). On an error it prints "workflow failed to start: <message>" and exits with code 1.
3. Calls `create_app(...)` and `uvicorn.run(app, host="127.0.0.1", port=8000)` (R1.4).

**App factory.** `create_app(config, *, db_path=DEFAULT_DB_PATH, history_client=None, sleep=asyncio.sleep, scheduler=None, logger=None)`. `DEFAULT_DB_PATH` is `services/workflow/data/runs.sqlite3`, resolved from the package folder. The folder is created if missing (R4.10). FastAPI is created with `docs_url=None`, `redoc_url=None` and `openapi_url=None`, so no generated pages are exposed.

**Middleware, outermost first.**
1. Security headers on every response: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'` (R1.6).
2. Preflight error rewrite: `CORSMiddleware` answers a rejected preflight with a plain-text 400. This middleware replaces that body with the `ApiError` for 400 `invalid_request`, so every non-2xx response is an `ApiError` (R6.6).
3. `CORSMiddleware(allow_origins=[WEB_ORIGIN], allow_methods=["GET"], allow_headers=[], allow_credentials=False)` (R10.3).

**`GET /health`** returns 200 `{ "status": "ok" }` (R1.5).

### 2.4 Run state machine (task 3.1)

```python
Status = Literal["pending", "running", "succeeded", "failed"]

@dataclass(frozen=True)
class Run:
    id: str
    event_id: str
    request_id: str
    status: Status
    attempts: int

ALLOWED = {("pending", "running"), ("running", "succeeded"), ("running", "failed")}

def transition(run: Run, to: Status) -> Run   # returns a new Run, or raises InvalidTransition
```

`transition` is pure (R2.1). A new run is created `pending` with `attempts` 0 (R2.3). Any pair not in `ALLOWED`, including from `succeeded` or `failed` and `running` to `pending`, raises `InvalidTransition` and returns nothing (R2.4, R2.5, R2.7, R2.8). `attempts` is changed with `dataclasses.replace` by the runner, not by `transition`.

### 2.5 Config and tokens (tasks 3.4 and 3.7, all three services)

**workflow `load_config(env)`** returns `Config(web_origin, history_url, history_to_workflow_token, workflow_to_history_token)`:
- Each variable must be non-empty after trimming. `HISTORY_URL` must be an `http:` or `https:` URL (R5.7). `WEB_ORIGIN` must be an origin: `http://` or `https://`, a host, an optional port, and nothing else. `*` and a value with a path are refused.
- Each token must not equal `replace-with-a-long-random-value` and must be at least 32 characters (R13.2-R13.4).
- The two tokens must differ (R13.9).
- Errors name the variable or variables and never include a value (R13.5). The messages match the Node ones: "X is required.", "X must not be the placeholder value.", "X must be at least 32 characters.", "X and Y must have different values."

**history `loadConfig`** adds `workflowUrl` (`WORKFLOW_URL`, http or https), `historyToWorkflowToken` and `workflowToHistoryToken`. The Part 2 `token()` check becomes `token(name, value)` and runs for all three tokens, with the same messages as now for `HISTORY_TO_REALTIME_TOKEN` (R13.8). Then every pair of the three tokens must differ (R13.9). No bypass flag (R7.18, R9.9).

**realtime** is not changed. It already applies the rule to `HISTORY_TO_REALTIME_TOKEN`, and loads only one token (R13.1).

**.env.example files** (R1.3, R13.6, R14.5, R14.6):

| File | Adds |
|---|---|
| `services/workflow/.env.example` | `WEB_ORIGIN=http://localhost:3000`, `HISTORY_URL=http://127.0.0.1:3001`, `HISTORY_TO_WORKFLOW_TOKEN=replace-with-a-long-random-value`, `WORKFLOW_TO_HISTORY_TOKEN=replace-with-a-long-random-value` |
| `services/history/.env.example` | `WORKFLOW_URL=http://127.0.0.1:8000`, and the two tokens as placeholders, each with a comment naming the other `.env` file that must hold the same value |
| `web/.env.example` | `NEXT_PUBLIC_WORKFLOW_URL=http://127.0.0.1:8000` |

### 2.6 workflow `POST /events` (task 3.4)

The route takes the raw `Request`, so FastAPI never parses the body before the token check. Steps (R5.4, R6.8):

| Step | Check | Failure |
|---|---|---|
| 1 | `Authorization` is exactly `Bearer <token>`, and the token matches `HISTORY_TO_WORKFLOW_TOKEN` | 401 `unauthorized`. The body is not read |
| 2 | `Content-Length`, if present, is at most 10 240, and the streamed body stays within 10 240 bytes | 413 `payload_too_large`. Reading stops at the limit |
| 3 | `Content-Type` is `application/json`, and `CreatedEvent.model_validate_json(body)` passes | 400 `invalid_request` |
| 4 | `store.insert_if_new(run, event_json)`. If a new run was stored, `scheduler.schedule(run.id)` | 202, empty body |

**Token compare.** `auth.py` hashes the received and configured tokens with SHA-256 and compares the digests with `hmac.compare_digest`, the same approach as `realtime` (R5.5). A missing header, another scheme, an empty token or extra spaces is a 401. Any other token, including another link's, fails the compare (R5.2, R5.3).

**`CreatedEvent`** is `workflow`'s own copy of the `Event` contract, narrowed to `request.created` (R6.1, R14.1). It uses `ConfigDict(extra="forbid", strict=True)`:
- `id` and `requestId` are UUID strings, `seq` an integer of at least 1, `at` an ISO 8601 datetime, `actor` one of `Alice`, `Bob` and `workflow`, and `type` the literal `request.created`.
- `changes` is a strict model with all four fields required: `title` 1-200 characters, `priority`, `status`, and `assignee` `null` or 1-50 characters. `workflow` does not check trimming, because `history` trims and JavaScript and Python disagree on which characters are whitespace.
- `undoes` is not allowed (R6.2).

**Repeated event.** `runs.event_id` is `UNIQUE`. `insert_if_new` uses `INSERT ... ON CONFLICT(event_id) DO NOTHING`. If nothing is inserted, the route returns 202 and does not schedule anything. The first run and its stored event stay unchanged (R6.5).

**Errors** (R6.6, R6.7, R6.9, R6.10). Exception handlers return `ApiError` JSON for:

| Cause | Status | `code` | `message` |
|---|---|---|---|
| Missing, malformed or wrong token | 401 | `unauthorized` | "Unauthorized." |
| Body over 10 KB | 413 | `payload_too_large` | "The request body is too large." |
| Wrong content type, malformed JSON, invalid event, rejected preflight, FastAPI `RequestValidationError` | 400 | `invalid_request` | "The request is invalid." |
| Unmatched route, or Starlette's 404 or 405 | 404 | `not_found` | "Not found." The path is never included |
| Anything else | 500 | `internal_error` | "Something went wrong." The real error is logged on the server only |

Request headers and bodies are never logged (R5.11).

### 2.7 Runner, retries and the high priority rule (tasks 3.2 and 3.6)

**Scheduler.** `TaskScheduler.schedule(run_id)` starts `asyncio.create_task(runner.run(run_id))` and keeps the task in a set until it ends, logging any unexpected exception. Tests pass a recording scheduler to the routes, and call `runner.run` directly.

**Runner loop.** `Runner(store, handlers, sleep, logger)`:

```
run = store.get(run_id); event = store.event_for(run_id)
if run.status == "pending": run = save(transition(run, "running"))
loop:
  if run.attempts >= 3: save(transition(run, "failed")); return       # only reached on resume
  run = save(replace(run, attempts=run.attempts + 1))                 # before the call (R3.10)
  outcome = await attempt(event)
  decision = decide(outcome, run.attempts)
  Succeed: save(transition(run, "succeeded")); return
  Fail:    save(transition(run, "failed")); log; return
  Retry(wait): await sleep(wait)
```

`attempt(event)` runs each handler whose `applies(event)` is true, in order, and returns the first outcome that is not `ok`. If no handler applies, the outcome is `no_rule`, and the run succeeds with `attempts` 1 (R3.11, R8.2). Adding a rule means adding a handler to the list passed to `Runner`. The runner does not change (R8.10).

**`decide(outcome, attempts)`** is pure (`domain/retry.py`):

| Outcome | Decision |
|---|---|
| `ok`, `nothing_to_do` (409), `no_rule` | Succeed (R3.8) |
| `fail` | Fail at once (R3.9, R8.8, R8.9) |
| `retry(retry_after)` and `attempts` < 3 | Retry. The wait is `min(retry_after, 30)` if `retry_after` is set, otherwise `[1, 2][attempts - 1]` seconds (R3.2, R3.4, R3.5) |
| `retry(...)` and `attempts` is 3 | Fail (R3.7) |

The `Retry-After` maximum is 30 seconds (R3.4).

**`classify(result)`** turns one `history` answer into an outcome:

| Answer | Outcome |
|---|---|
| Network error, including the 5-second timeout (`httpx.TransportError`) | `retry(None)` (R3.2, R3.13) |
| 5xx | `retry(None)` |
| 429 | `retry(n)` if `Retry-After` is a whole number of seconds (`^\d+$` after trimming), otherwise `retry(None)` (R3.3-R3.5) |
| 409 | `nothing_to_do` |
| 200 with a body that passes `AssignedEvent` | `ok` |
| 200 with any other body | `fail`, logged as "Run <id>: history returned an invalid response." (R8.7, R8.8) |
| Any other `httpx.HTTPError`, such as a `DecodingError` from a broken content encoding | `fail`, not retried. The reason is the error class name |
| 3xx | `fail` (R8.9) |
| Any other status | `fail` |

`AssignedEvent` is a strict model of the `Event` that `history` returns: `type` `request.updated`, `actor` `workflow`, `requestId` equal to the run's, and `changes` exactly `{ "assignee": "on-call" }`.

**`HighPriorityHandler`.** `applies(event)` is `event.changes.priority == "high"`. `handle(event)` calls `history_client.assign_on_call(event.requestId)` and classifies the answer (R8.1).

**`HttpHistoryClient`** uses one `httpx.AsyncClient(base_url=HISTORY_URL, timeout=5.0, follow_redirects=False)`. `assign_on_call(request_id)` sends `PATCH /requests/{request_id}` with `Authorization: Bearer <WORKFLOW_TO_HISTORY_TOKEN>` and the JSON body `{"changes": {"assignee": "on-call"}}` (R8.3-R8.5, R3.12). `request_id` is already a validated UUID, so it cannot change the path. It returns the status, the `Retry-After` header and the body bytes, and lets `httpx.TransportError` reach `classify`. Tests use `httpx.MockTransport`.

**Logging.** A failed run logs "Run <id> failed after <n> attempts: <reason>", where the reason is a status or an error class name. If an attempt raises an unexpected exception, the runner marks the run `failed` and logs it the same way, with the error class name only. Tokens, headers and bodies are never logged.

### 2.8 Run storage and resume (task 3.3)

`SqliteRunStore(path)` opens one `sqlite3` connection in autocommit mode and creates the table if needed:

```sql
CREATE TABLE IF NOT EXISTS runs (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL UNIQUE,
  request_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'running', 'succeeded', 'failed')),
  attempts INTEGER NOT NULL CHECK (attempts BETWEEN 0 AND 3),
  event_json TEXT NOT NULL
)
```

- Every query uses `?` parameters (R4.2).
- `event_json` holds the validated event, so a resumed run still knows the priority. It is never returned by `GET /runs`.
- `save(run)` updates status and `attempts` in one statement before the runner continues (R4.3).
- `list_all()` returns runs `ORDER BY rowid`, which is creation order (R10.6).
- `unfinished()` returns runs whose status is `pending` or `running`.
- `RunStore` is a `Protocol`. The runner and routes depend on it (R4.9).

**Resume** (R4.4-R4.7). The FastAPI lifespan calls `scheduler.schedule(run.id)` for each unfinished run at startup. The runner loop above handles both cases. A `pending` run becomes `running`. A run with fewer than 3 attempts starts its next attempt with no wait. A run already at 3 becomes `failed`. On shutdown the lifespan cancels the tasks, and their runs stay unfinished until the next start. A repeated `PATCH` after a crash gets 409 and the run succeeds.

Tests use `tmp_path` for the database (R4.11).

### 2.9 workflow `GET /runs` (task 3.8)

Returns 200 with a JSON array of `{ id, eventId, requestId, status, attempts }` for every run, in creation order, with no parameters (R10.1, R10.5, R10.6). It needs no token and changes nothing (R10.2). CORS is the browser restriction from section 2.3, and grants nothing beyond reading (R10.4).

### 2.10 history: the workflow caller (task 3.5)

**Caller identity.** A new middleware replaces the Part 1 "`Authorization` on `PATCH`" check, in the same place: after the rate limit and before `express.json` (R7.3):

```
header absent                                   -> caller = browser, next()
PATCH and header matches WORKFLOW_TO_HISTORY    -> caller = workflow, next()
PATCH otherwise                                 -> 401 unauthorized              (R7.4)
not PATCH, valid workflow token, not GET /health -> 403 forbidden                (R7.9)
not PATCH otherwise                             -> next(), as in Part 1          (R7.10)
```

`routes/auth.ts` parses `Bearer <token>` and compares SHA-256 digests with `crypto.timingSafeEqual`, as `realtime` does (R7.1, R7.2). The rate limiter is unchanged, so `workflow` writes count toward it and can get 429 (R7.14).

**PATCH route.** If the caller is `browser`, the Part 1 path runs unchanged (R7.5). If the caller is `workflow`:
1. `requestId` is a UUID (400).
2. `workflowUpdateBody` is `z.strictObject({ changes })`, with the same `changes` schema as browser edits. `actor` or any other field is a 400 (R7.6).
3. `service.updateAsWorkflow(id, changes)`, inside the write queue:
   - `findRequest` (404).
   - Permission: `changes` must have only the key `assignee`, with the value `on-call` after trimming. Otherwise `ForbiddenError` (403) (R7.7, R7.8).
   - Precondition: the request must be `high` priority with `assignee` `null`. Otherwise `PreconditionFailedError` (409), with nothing appended (R7.11).
   - The no-op check runs last (R7.12). After the precondition it cannot fail, but it stays in place so the order is explicit.
   - `append(id, 'request.updated', 'workflow', changes)`, which persists, publishes to `realtime` and returns the event (R7.15, R7.16).

**Error bodies.** These are the codes that pull request #22 adds to the `SPEC.md` section 5 error table:

| Status | `code` | `message` |
|---|---|---|
| 403 | `forbidden` | "Not permitted." |
| 409 | `precondition_failed` | "The request is no longer high priority and unassigned." |

`workflow` acts on the status only, so the `code` values do not affect its behavior.

**Full `PATCH` check order** (R7.13): 429, 401, 413, 400, 404, 403, 409, then the no-op check.

### 2.11 history: the outbox (task 3.7)

**Pieces.**

```ts
interface WorkflowDelivery { deliver(event: Event): Promise<boolean> }   // true only on 202. Never throws
interface DeliveredLog { has(eventId: string): boolean; add(eventId: string): Promise<void> }
```

- `HttpWorkflowDelivery(workflowUrl, token, fetch, logger, timeoutMs = 2000)` posts the event to `new URL('/events', workflowUrl)` with `Authorization: Bearer <HISTORY_TO_WORKFLOW_TOKEN>`, `content-type: application/json`, `redirect: 'error'` and an abort after `timeoutMs`. It returns `status === 202` and never reads the body. A redirect, a rejection or an abort returns `false` (R9.2-R9.5, R9.16).
- `JsonlDeliveredLog.open(path, logger)` reads `services/history/data/delivered.jsonl`, one `{"eventId":"..."}` per line. Lines that do not parse, such as a partial line from a crash, are skipped and their number is logged. The worst result is one repeated delivery, which `workflow` answers with 202 and no new run (R9.12). `add` appends one line.
- `Outbox(events: EventReader, delivered, delivery, timers, logger, retryMs = 5000)`.

**Pending.** `start()` builds the queue from the event log: every `request.created` event whose id is not in the delivered log, in `seq` order (R9.13, R9.14). This is also how an event persisted just before a crash is found again (R9.7). On the first start of Part 3 the delivered log is empty, so every older `request.created` event is delivered (R9.15).

**Hand-off.** `TrackerService` gets a fifth constructor argument, `outbox: { enqueue(event: Event): void }`. In `append`, after the store append and the Part 2 publish, a `request.created` event is passed to `enqueue`. Nothing is awaited, so the response does not wait for delivery (R9.1, R9.8, R9.11).

**Delivery loop.** One event at a time:
1. If a delivery is in progress, or a retry timer is waiting, `enqueue` only adds to the queue.
2. Otherwise, deliver the first event. On `true`, `await delivered.add(id)`, remove it from the queue, and continue with the next one straight away.
3. On `false`, set one timer for `retryMs` and retry the same event when it fires (R9.6).

If `delivered.add` fails, the error is logged and the event stays first in the queue, so it is delivered again later.

**Maximum time between attempts.** The wait is always 5 seconds and never grows. Each attempt is cut off after 2 seconds. So two attempts for the same event start at most 7 seconds apart (R9.17).

**Timers.** `timers` is `{ setTimeout, clearTimeout }`, injected so tests use Vitest fake timers (R9.10). The real timer is `unref()`ed so it never keeps the process alive.

**Logging.** The first failed attempt for an event logs "Delivering event seq N to workflow failed: <status or error name>." Later failures for the same event are not logged. Success after a failure logs "Delivered event seq N to workflow after <k> attempts." The token, headers and body are never logged.

**Wiring.** `AppOptions` gains a required `delivery: WorkflowDelivery`, plus optional `deliveredFile` and `timers`. `createApp` opens the delivered log, builds the outbox, and calls `start()`. `server.ts` builds `HttpWorkflowDelivery` from config. `tests/support.ts` passes a recording delivery that returns `true`.

**Known risk.** An event that `workflow` always rejects, for example with 400, blocks the queue behind it and is retried every 5 seconds without end. `SPEC.md` asks for retries until 202. The first failure is logged.

### 2.12 web: run status (task 3.9)

**Client.**

```ts
interface RunsClient { listRuns(): Promise<Run[]> }
```

- `HttpRunsClient(workflowUrl, fetch)` sends `GET <url>/runs`. A network error, a non-2xx answer or a response that fails `runListSchema` throws `RunsError`. As in `HttpClient`, zod details are logged only when `NODE_ENV === 'development'` (R10.9).
- `runSchema` is a strict object: `id`, `eventId` and `requestId` are UUIDs, `status` is one of the four values, and `attempts` is an integer from 0 to 3.
- `createRunsClient(demo?)` returns a `DemoRunsClient` in demo mode, and otherwise an `HttpRunsClient`. If `NEXT_PUBLIC_WORKFLOW_URL` is not set, it throws a setup error, like `createTrackerClient` (R10.7).
- `web` calls only `GET /runs` and holds no token (R10.8).

**Hook.** `useRuns({ random = Math.random } = {})` uses `useQuery({ queryKey: runsQueryKey, queryFn: () => client.listRuns(), retry: false, refetchInterval })`. It is the only owner of run data (R11.2, R11.3). `refetchInterval` receives the query and calls the pure function `runsRefetchInterval({ status, failureCount, runs, requestIds, firstSeen, now, random })`, which returns the first match:

| Condition | Next fetch |
|---|---|
| The last fetch failed (`status` is `error`) | After `backoff(failureCount - 1, random)` (R11.11) |
| Any run is `pending` or `running` | After 2 000 ms (R11.4) |
| A request has no run, and `now - firstSeen[id]` is under 30 000 ms | After 2 000 ms (R11.10) |
| Otherwise | `false`: polling stops (R11.12) |

- `backoff` is the Part 2 function from `features/realtime/lib/backoff.ts`: `min(30 000, 1 000 * 2^attempt) * (0.5 + random() * 0.5)` ms, so 0.5-1 s, then 1-2 s, and so on, never above 30 s. The realtime feature's `index.ts` exports it, so the workflow feature imports it through the public interface. `failureCount` is the number of fetches that failed in a row, and it is 0 after a successful fetch. `useRuns` counts it itself, as the query's `errorUpdateCount` minus its value at the last success. TanStack Query's `fetchFailureCount` cannot be used, because with `retry: false` it resets to 0 at the start of every fetch, so it is never above 1.
- `firstSeen` is a `Map<string, number>` in a `useRef`. Each time the interval is computed, a request without a run that is not in the map is added with `now`, and a request that now has a run is removed. This is polling bookkeeping, not server data. After 30 seconds, a request with no run stops being polled for and keeps showing no run status (R11.8, R11.10).
- `now` is `Date.now()`, so Vitest fake timers control it. `random` is injected for tests (R11.13).
- `requestIds` comes from `useRequests()`, imported through the requests feature's `index.ts`. A change to the request list re-renders the hook, and TanStack Query computes the interval again, so a new request restarts a stopped poll (R11.12).

The 30-second window exists because a new request's run only appears after the outbox delivers it, which can be after the create response.

**Components.**
- `RunStatus({ requestId })` renders `<Badge>Automation: running</Badge>` for the request's run, using the same four words as the status. It shows nothing when the request has no run, or when run data is unavailable (R11.1, R11.5, R11.8).
- `RunStatusNotice` renders `<p>Run status unavailable</p>` once, above the list, while the runs query is in an error state. It disappears after the next successful fetch (R11.9, R11.11).
- `RequestList` gets an optional prop `extra?: (request: Request) => ReactNode`, rendered inside each item. `page.tsx` passes `(request) => <RunStatus requestId={request.id} />`. So the requests feature never imports the workflow feature, and there is no import cycle.

Reading and writing through `history` do not depend on the runs query, so a stopped `workflow` only affects run status (R11.6).

`Providers` creates the runs client once and wraps the app in `RunsClientProvider`.

### 2.13 web: mock workflow in demo mode (task 3.10)

**DemoClient additions.**
- `onCreated(listener)`: called with `{ requestId, priority }` after each `createRequest` in this tab, including one that could not be saved. It returns an unsubscribe function, like `onSaveFailed`.
- `assignOnCall(requestId)`: syncs from storage, then calls `engine.assignOnCall(requestId)`. It saves and posts the event on the `BroadcastChannel` like any other change, so other tabs see the assignment (R12.4, R12.11). It resolves to `'assigned'`, or to `'nothing_to_do'` when the engine returns 409.
- `engine.assignOnCall(id)` returns 404 for an unknown id, or 409 `precondition_failed` unless the request is `high` and unassigned. Otherwise it appends a `request.updated` event with `actor: 'workflow'` and `changes: { assignee: 'on-call' }`.

Neither method is on `TrackerClient`. The requests feature's `index.ts` exports `DemoClient` so that `Providers` can check `client instanceof DemoClient`.

**DemoRunsClient** (`implements RunsClient`):

```ts
new DemoRunsClient({
  source,        // { onCreated, assignOnCall }, which the DemoClient satisfies
  onAssigned,    // (requestId) => void. Providers invalidates the requests and events queries
  onChange,      // () => void. Providers invalidates the runs query
  setTimer,      // injected, so tests use fake timers
  newId,
  stepMs = 1000,
})
```

- `start()` subscribes to `source.onCreated` and returns the function that unsubscribes. The constructor does not subscribe. React Strict Mode creates state twice in development and keeps one copy, and a constructor that subscribed would leave the discarded copy making a second run for each request. `Providers` calls `start()` in an effect.
- On each `onCreated`, it adds a run `{ status: 'pending', attempts: 0 }`, for every priority (R12.2).
- After `stepMs`, the run becomes `running` with `attempts: 1`.
- After another `stepMs`: for a high priority request it awaits `source.assignOnCall(requestId)`, and calls `onAssigned` if that resolves to `'assigned'`. For other priorities it changes nothing (R12.4, R12.5). Then the run becomes `succeeded`.
- The delay is the same for every priority: 1 second to `running` and 2 seconds to `succeeded` (R12.3).
- `onChange` is called after a run is created, after it becomes `running`, and after it becomes `succeeded` (after `onAssigned`, if there was one).
- A failure inside `assignOnCall` is caught, and the run still succeeds, because the mock never fails a run (R12.6).
- Runs live in a `Map` in memory only, and are never written to `localStorage` (R12.7). `listRuns()` returns copies, in creation order.

`onAssigned` exists because a tab does not receive its own `BroadcastChannel` messages. Without it, the tab that created the request would show the assignment only on its next refetch.

`onChange` exists because `web` fetches the runs only every 2 seconds, and the mock steps are 1 second apart. Without it, the page would skip the `pending` and `running` steps that F-3.10 and F-3.11 expect to see. `Providers` invalidates the runs query, which fetches them at once.

Only the tab that created the request creates a run. Other tabs see the `on-call` assignment through the Part 2 tab sync, but no run status (R12.11). After a refresh, earlier requests have no run and show no run status. They are polled for 30 seconds against the in-memory mock, which makes no network call, and then polling stops.

### 2.14 Trust boundaries

| Boundary | Untrusted input | Control |
|---|---|---|
| Any caller to `workflow` `POST /events` | Header, body | Bearer token compared in constant time, before the body is read. 10 KB limit. Strict Pydantic `CreatedEvent`. One run per event id (R5, R6) |
| `history` to `workflow` | Response | Only the status is used. 202 means delivered. Anything else, including a redirect, is retried (R9) |
| Any caller to `history` `PATCH` with a token | Header, body | Token identifies `workflow`. Strict `{ changes }` body. Only `assignee: "on-call"` on a high priority, unassigned request (403, 409). Actor set by the server. Rate limit applies (R7) |
| Valid workflow token on other `history` endpoints | Header | 403 before the body is read (R7.9) |
| `workflow` to `history` | Response | Strict `AssignedEvent` on 200. No redirects. 5-second timeout (R3, R8) |
| Browser to `workflow` `GET /runs` | Request | Read only. CORS for `WEB_ORIGIN`, which grants nothing else (R10) |
| `workflow` to `web` | `GET /runs` response | Strict zod `runListSchema` at the point of entry. Failure shows "Run status unavailable" (R10.9, R11.9) |
| Secrets | `HISTORY_TO_WORKFLOW_TOKEN`, `WORKFLOW_TO_HISTORY_TOKEN` | Only in the `.env` files of `history` and `workflow`. Placeholder and length checks, distinct values, never logged or put in `NEXT_PUBLIC_` (R13) |

There is still no login and no TLS. Anyone who can reach `workflow` can read all runs. That data is ids and statuses, and the same requests are readable from `history`.

### 2.15 README (tasks 3.6, 3.7 and 3.10)

- Task 3.6: `workflow` in the packages table, Python setup (`python3 -m venv .venv`, `.venv/bin/pip install -r requirements-dev.txt`), `cp services/workflow/.env.example services/workflow/.env`, and starting it with `.venv/bin/python -m workflow`.
- Task 3.7: `history` now needs `WORKFLOW_URL`, `HISTORY_TO_WORKFLOW_TOKEN` and `WORKFLOW_TO_HISTORY_TOKEN`. Each token must have the same value in the two `.env` files that share it, must not be the placeholder, must be at least 32 characters, and must differ from the other tokens. Saving still works when `workflow` is stopped, and waiting requests are processed after it restarts. On the first start, older high priority unassigned requests are assigned to `on-call` (R14.7, R9.15).
- Task 3.10: a `docs(repo)` commit describes Part 3 as built (R16.3). It says that demo runs are kept in memory only, and lists under known limitations that other demo tabs do not show run status (R12.12).

### 2.16 Packages

| Package | Dependencies | Dev dependencies |
|---|---|---|
| `services/workflow` | `fastapi`, `uvicorn`, `httpx`, `pydantic`, and their transitive dependencies, pinned | `pytest`, `pytest-cov`, `pip-audit`, pinned |
| `services/history` | no change. Uses Node 24's global `fetch` | no change |
| `web` | no change | no change |

All listed packages are in `SPEC.md` section 15. Versions are checked on PyPI when installing.

### 2.17 Testing approach

- `workflow` API tests use FastAPI's `TestClient` against `create_app` with generated tokens (`secrets.token_hex(32)`), a `tmp_path` database, a recording scheduler and a fake `HistoryClient`. Runner tests call `runner.run` directly with a fake `sleep` that records each wait and returns at once. No test sleeps (R15.2).
- `HttpHistoryClient` tests use `httpx.MockTransport`.
- `history` tests use the existing `tests/support.ts`, a recording delivery, a fake `fetch` for `HttpWorkflowDelivery`, and Vitest fake timers for the outbox.
- `web` tests use fake `RunsClient`s, the shared `runsClientContract(factory)` for both clients (R12.10), and fake timers for `DemoRunsClient`.
- Each test name starts with its ID from section 4. Python names use `test_T_3_N_...` (R15.3).
- CI runs the `workflow` tests in the existing `test` job (section 2.19).
- At the end of Part 3: `workflow` coverage is reported against 80% with `pytest --cov=workflow`, `npm audit` is run in each Node package, and `.venv/bin/pip-audit -r requirements.txt` is run in `services/workflow`. Nothing is upgraded (R15.6, R15.7).

### 2.18 Verification for items without tests

| Item | Verification |
|---|---|
| `chore(workflow)` setup in 3.1 | A fresh `.venv` installs from `requirements-dev.txt`. Every line in both files is pinned with `==`. `.venv/bin/pytest` passes. `.env.example` has placeholders only |
| `chore(repo)` CI in 3.1 | The B9 pull request's `test` job runs pytest for `workflow` and passes |
| `chore(repo)` `.gitignore` in 3.1 | `git status` shows nothing from `.venv/`, `data/`, `__pycache__/`, `.pytest_cache/` or `.coverage` after a test run |
| Startup in 3.6 | `.venv/bin/python -m workflow` listens on `127.0.0.1:8000`. With a missing, placeholder or short token, it exits with code 1 and the message names the variable only |
| `POST /events` without a token | `curl -i -X POST http://127.0.0.1:8000/events` returns 401 |
| README in 3.6, 3.7 and 3.10 | Follow it from a fresh clone: copy the four `.env.example` files, set the tokens, start `history`, `realtime`, `workflow` and `web`. Part 3 is described as built, with the demo limits |

### 2.19 CI (task 3.1)

A `chore(repo)` commit extends the existing `test` job in `.github/workflows/ci.yml`, after the Node unit tests. No new job is added, and the Node steps do not change (R15.8):

```yaml
      - uses: actions/setup-python@<current major tag>
        with:
          python-version: '3.11'
          cache: pip
          cache-dependency-path: services/workflow/requirements*.txt
      - name: Install workflow dependencies
        run: |
          python -m venv services/workflow/.venv
          services/workflow/.venv/bin/pip install -r services/workflow/requirements-dev.txt
      - name: workflow tests
        working-directory: services/workflow
        run: .venv/bin/pytest
```

The action is pinned by version tag, like the other actions in the file. The major version is checked when adding it. Pinning all actions by commit SHA is the open senior-review note in `PROGRESS.md`.

## 3. Functional test specs

Rows with a task are covered by component or API tests. Rows marked "User check" are confirmed by the user and are never ticked by an agent.

| ID | Scenario | Given | When | Then | Task |
|---|---|---|---|---|---|
| F-3.1 | High priority assigns itself | All services running | I create a high priority request | It shows `on-call` with no further action, and its history shows an event by `workflow` | 3.6 |
| F-3.2 | Other priorities are left alone | All services running | I create a normal priority request | It stays unassigned, and its run shows "succeeded" | 3.6 |
| F-3.3 | Someone assigned it first | A high priority request was assigned to Bob before its run called `history` | The run calls `history` | Bob stays assigned, and the run shows "succeeded" | 3.6 |
| F-3.4 | Saving with workflow down | `workflow` is stopped | I create, edit and undo | Each works as before | 3.7 |
| F-3.5 | Catch up after workflow restarts | I created a high priority request while `workflow` was stopped | `workflow` starts again | The request is assigned to `on-call` within about 5 seconds | 3.7 |
| F-3.6 | Catch up after history restarts | `history` stopped straight after saving a high priority request | `history` and `workflow` run again | The request is assigned to `on-call` | 3.7 |
| F-3.7 | Run status while it runs | A run is pending | I look at the request | It shows "Automation: pending", then "running", then "succeeded", without a refresh | 3.9 |
| F-3.8 | Run status unavailable | `workflow` is stopped | I open the app | "Run status unavailable" is shown once, and the list works | 3.9 |
| F-3.9 | Undo the automatic assignment | A request was assigned to `on-call` by `workflow` | I click Undo | The assignee returns to unassigned | 3.6 |
| F-3.10 | Demo assigns high priority | Demo mode | I create a high priority request | The run shows pending, running, then succeeded, and the request shows `on-call` by `workflow` | 3.10 |
| F-3.11 | Demo other priorities | Demo mode | I create a low priority request | The run shows pending, running, then succeeded, and the request stays unassigned | 3.10 |
| F-3.12 | Demo second tab | Two demo tabs are open | I create a high priority request in tab A | Tab B shows the request and the `on-call` assignment, without run status | 3.10 |
| F-3.15 | Run status comes back | "Run status unavailable" is shown because `workflow` is stopped | `workflow` starts again | Run status appears within about 30 seconds, without a refresh, and the message goes away | 3.9 |
| F-3.13 | Part 3 done | All four processes running | I create a high priority request | It is assigned to `on-call` with no user action | User check |
| F-3.14 | Demo automation on the live link | The GitHub Pages demo | I create a high priority request | It is assigned to `on-call`, and run status shows succeeded | User check |

## 4. Technical test specs

Levels: Unit (one module), API (a service over HTTP: `TestClient` for `workflow`, supertest for `history`), Hook (a React hook with `renderHook`), Component (React with RTL), Contract (a shared suite).

### workflow: setup, state machine, retry, storage

| ID | Level | Component | Case | Expected | Task |
|---|---|---|---|---|---|
| T-3.1 | Unit | workflow test setup | A trivial test | Passes | 3.1 |
| T-3.2 | API | `GET /health` | Request | 200 with only `{ "status": "ok" }` | 3.1 |
| T-3.3 | API | security headers | `GET /health` | The four headers in section 2.3 are present | 3.1 |
| T-3.4 | Unit | `transition` | `pending` to `running`, `running` to `succeeded`, `running` to `failed` | Each returns a new run with that status. The input is unchanged | 3.1 |
| T-3.5 | Unit | `transition` | `pending` to `succeeded`, `running` to `pending`, and any move from `succeeded` or `failed` | Raises `InvalidTransition` | 3.1 |
| T-3.6 | Unit | new run | Created from an event | Status `pending`, `attempts` 0 | 3.1 |
| T-3.7 | Unit | `decide` | `ok`, `nothing_to_do`, `no_rule` | Succeed | 3.2 |
| T-3.8 | Unit | `decide` | `retry(None)` after attempts 1 and 2 | Retry with waits of 1 and 2 seconds | 3.2 |
| T-3.9 | Unit | `decide` | `retry(...)` after attempt 3 | Fail | 3.2 |
| T-3.10 | Unit | `decide` | `retry(7)` and `retry(120)` after attempt 1 | Waits of 7 and 30 seconds | 3.2 |
| T-3.11 | Unit | `decide` | `fail` after attempt 1 | Fail | 3.2 |
| T-3.12 | Unit | Runner | Handler returns retry, retry, then ok | Run `succeeded`, `attempts` 3, fake sleep saw `[1, 2]` | 3.2 |
| T-3.13 | Unit | Runner | Handler always returns retry | Run `failed`, `attempts` 3, fake sleep saw `[1, 2]`, three handler calls | 3.2 |
| T-3.14 | Unit | Runner | Handler returns fail | Run `failed`, `attempts` 1, no sleep | 3.2 |
| T-3.15 | Unit | Runner | No handler applies | Run `succeeded`, `attempts` 1, no handler call | 3.2 |
| T-3.16 | Unit | Runner | A recording store | `attempts` is saved before each handler call, and the status after it | 3.2 |
| T-3.17 | Unit | `SqliteRunStore` | Insert, save, reopen the same file | The run and its event are read back unchanged | 3.3 |
| T-3.18 | Unit | `SqliteRunStore` | `insert_if_new` twice with one event id | Second returns false. One row | 3.3 |
| T-3.19 | Unit | `SqliteRunStore` | A request id and an event field holding `'); DROP TABLE runs; --` | Stored and read back as text. The table is intact | 3.3 |
| T-3.20 | Unit | `SqliteRunStore` | Runs in all four statuses | `unfinished()` returns the `pending` and `running` ones. `list_all()` is in creation order | 3.3 |
| T-3.21 | API | resume | Database with a `pending` and a `running` run, app started | Both are scheduled at startup. Finished runs are not | 3.3 |
| T-3.22 | Unit | Runner resume | A `running` run with `attempts` 1 | Next attempt starts with no sleep. `attempts` becomes 2 | 3.3 |
| T-3.23 | Unit | Runner resume | A `running` run with `attempts` 3 | Becomes `failed`. No handler call | 3.3 |
| T-3.24 | Unit | Runner resume | A `pending` run | Becomes `running`, then runs attempt 1 | 3.3 |
| T-3.122 | API | shutdown | App started and then stopped | The scheduler's tasks are cancelled | 3.3 |
| T-3.123 | API | `create_app` | `db_path` in a folder that does not exist | The folder is created | 3.3 |
| T-3.124 | Unit | `TaskScheduler` | `schedule(run_id)` | The runner runs that run | 3.3 |
| T-3.125 | Unit | `TaskScheduler` | A task is still running, then `cancel_all()` | The task is cancelled | 3.3 |
| T-3.126 | Unit | `TaskScheduler` | The runner raises | The error is logged and not raised | 3.3 |
| T-3.134 | Unit | Runner | A handler raises an unexpected exception | Run `failed`, `attempts` 1, no wait. The log has the error name and no detail | 3.2 |

### workflow: `POST /events` and config

| ID | Level | Component | Case | Expected | Task |
|---|---|---|---|---|---|
| T-3.25 | API | `POST /events` | Valid token and `request.created` event | 202, empty body. One `pending` run is stored and scheduled | 3.4 |
| T-3.26 | API | `POST /events` | The same event sent twice, then again with a different title | 202 each time. One run. Scheduled once. Stored event unchanged | 3.4 |
| T-3.27 | API | `POST /events` | No `Authorization` header | 401 `unauthorized`. No run | 3.4 |
| T-3.28 | API | `POST /events` | Wrong token of the same length, and of a different length | 401 for each, with no 500 | 3.4 |
| T-3.29 | API | `POST /events` | `WORKFLOW_TO_HISTORY_TOKEN` and a generated `HISTORY_TO_REALTIME_TOKEN` | 401 for each | 3.4 |
| T-3.30 | API | `POST /events` | `Basic <token>`, `Bearer` with no token, the token with no scheme, two spaces | 401 for each | 3.4 |
| T-3.31 | API | check order | No token with malformed JSON, and no token with an 11 KB body | 401 for both | 3.4 |
| T-3.32 | API | `POST /events` | Valid token and an 11 KB body, with and without `Content-Length` | 413 `payload_too_large` | 3.4 |
| T-3.33 | API | check order | Valid token, 11 KB of malformed JSON | 413, not 400 | 3.4 |
| T-3.34 | API | `POST /events` | Valid token and malformed JSON, or a non-JSON content type | 400 `invalid_request` | 3.4 |
| T-3.35 | API | `POST /events` | Unknown field, wrong type, `request.updated`, `undoes` present, missing `changes` field, empty title, title over 200 characters, `seq` 0, non-UUID id | 400 `invalid_request` for each, never 422. No run | 3.4 |
| T-3.36 | API | routes | Unknown path, `GET /events`, `DELETE /runs`, `/docs` | 404 `not_found` `ApiError`, with no path in the message | 3.4 |
| T-3.37 | API | errors | The store raises | 500 `internal_error`, generic message. Error logged | 3.4 |
| T-3.38 | API | logs | Run T-3.25 to T-3.37 with a recording log handler | No token appears in any log line or response | 3.4 |
| T-3.39 | Unit | `load_config` | Each of the four variables missing or blank | Raises. The message names the variable and has no value | 3.4 |
| T-3.40 | Unit | `load_config` | `HISTORY_URL` is `ftp://x` or not a URL | Raises, naming `HISTORY_URL` | 3.4 |
| T-3.41 | Unit | `load_config` | Each token is the placeholder, or 31 characters | Raises, naming the token. No value in the message | 3.4 |
| T-3.42 | Unit | `load_config` | Each token is exactly 32 characters | Accepted | 3.4 |
| T-3.43 | Unit | `load_config` | The two tokens are equal | Raises, naming both variables, no value | 3.4 |
| T-3.44 | Unit | `env_file` | A file with comments, blank lines, `KEY=VALUE`, and a key also set in the environment | Comments and blanks skipped. The environment value wins | 3.4 |
| T-3.128 | Unit | `CreatedEvent` | The same list of characters at both ends of `title` and `assignee` | Accepted. `workflow` does not check trimming, because `history` owns it | 3.4 |
| T-3.129 | API | `POST /events` | The event `history` sends for the title `\u001cCrafted` | 202 and one run | 3.4 |
| T-3.130 | Unit | `load_config` | `WEB_ORIGIN` is `*`, `null`, a URL with a path, a trailing slash, a query, user info or a space, or has no http or https scheme | Raises, naming only `WEB_ORIGIN` | 3.4 |
| T-3.131 | Unit | `load_config` | `WEB_ORIGIN` is an http or https origin, with or without a port, or an IPv6 host | Accepted | 3.4 |
| T-3.135 | API | `POST /events` | The right token with `Digest`, `Basic` with two spaces, or `bearer` | 401 for each. These schemes are as long as `Bearer`, so a check that skips the scheme test would let them through | 3.4 |

### workflow: high priority rule and `GET /runs`

| ID | Level | Component | Case | Expected | Task |
|---|---|---|---|---|---|
| T-3.45 | Unit | `HighPriorityHandler` | `applies` for high, normal, low | True only for high | 3.6 |
| T-3.46 | Unit | `HttpHistoryClient` | `assign_on_call(id)` with `MockTransport` | `PATCH /requests/<id>` on `HISTORY_URL`, `Authorization: Bearer <WORKFLOW_TO_HISTORY_TOKEN>`, body `{"changes":{"assignee":"on-call"}}`, timeout 5 s | 3.6 |
| T-3.47 | Unit | `HttpHistoryClient` | Transport returns 302 to another host | No second request. The 302 is returned | 3.6 |
| T-3.48 | Unit | `classify` | 200 with a valid `AssignedEvent` | `ok` | 3.6 |
| T-3.49 | Unit | `classify` | 200 with invalid JSON, another `requestId`, `actor` `Alice`, or other `changes` | `fail` | 3.6 |
| T-3.50 | Unit | `classify` | 409 | `nothing_to_do` | 3.6 |
| T-3.51 | Unit | `classify` | 500, 503, `ConnectError`, `ReadTimeout` | `retry(None)` | 3.6 |
| T-3.52 | Unit | `classify` | 429 with `Retry-After: 4`, with ` 4 `, with an HTTP date, with `-1`, and without the header | `retry(4)`, `retry(4)`, `retry(None)`, `retry(None)`, `retry(None)` | 3.6 |
| T-3.53 | Unit | `classify` | 400, 401, 403, 404, 301, 204 | `fail` | 3.6 |
| T-3.54 | Unit | Runner with `HighPriorityHandler` | Fake client returns 409 | Run `succeeded`, `attempts` 1 | 3.6 |
| T-3.55 | Unit | Runner with `HighPriorityHandler` | Fake client returns 429, 429, 200 | Run `succeeded`, `attempts` 3, waits `[1, 2]` | 3.6 |
| T-3.56 | Unit | Runner with `HighPriorityHandler` | Normal priority event | Run `succeeded`, `attempts` 1, no client call | 3.6 |
| T-3.57 | Unit | logs | A run that fails on 401 | One log line with the run id and status. No token | 3.6 |
| T-3.58 | API | `GET /runs` | Three runs stored | 200, three items in creation order, each with exactly `id`, `eventId`, `requestId`, `status`, `attempts` | 3.8 |
| T-3.59 | API | `GET /runs` | No runs | 200 `[]` | 3.8 |
| T-3.60 | API | CORS | `GET /runs` with `Origin: WEB_ORIGIN` | `Access-Control-Allow-Origin` equals `WEB_ORIGIN` | 3.8 |
| T-3.61 | API | CORS | `GET /runs` with another origin | No `Access-Control-Allow-Origin` header. Never `*` | 3.8 |
| T-3.62 | API | CORS | Preflight from another origin | 400 `invalid_request` `ApiError` | 3.8 |
| T-3.63 | API | `GET /runs` | A request with a valid token | Same 200 response. The token grants nothing extra | 3.8 |
| T-3.132 | Unit | `HighPriorityHandler` | The client raises `httpx.DecodingError` | `fail` named `DecodingError`. No retry | 3.6 |
| T-3.133 | Unit | Runner with `HighPriorityHandler` | A 200 with `Content-Encoding: gzip` and a body that is not gzip | Run `failed`, `attempts` 1, no wait. The log names `DecodingError` | 3.6 |

### history

| ID | Level | Component | Case | Expected | Task |
|---|---|---|---|---|---|
| T-3.64 | API | workflow `PATCH` | Valid token, `{ changes: { assignee: "on-call" } }`, request high and unassigned | 200 `request.updated` event with `actor: "workflow"`. Appended once and published once | 3.5 |
| T-3.65 | API | workflow `PATCH` | Valid token, request already assigned to `on-call` | 409 `precondition_failed`, not 400. Nothing appended | 3.5 |
| T-3.66 | API | workflow `PATCH` | Valid token, request assigned to Bob, or priority normal | 409 for each. Nothing appended | 3.5 |
| T-3.67 | API | workflow `PATCH` | Valid token, `changes` with `priority`, `title` or `status`, `assignee: "Bob"`, `assignee: null`, or `on-call` plus another field | 403 `forbidden` for each. Nothing appended | 3.5 |
| T-3.68 | API | workflow `PATCH` | Valid token with `actor` in the body, or empty `changes` | 400 `invalid_request` | 3.5 |
| T-3.69 | API | check order | Valid token, forbidden change, unknown id | 404, not 403 | 3.5 |
| T-3.70 | API | check order | Valid token, forbidden change, request not high | 403, not 409 | 3.5 |
| T-3.71 | API | check order | Wrong token with an invalid body and with an 11 KB body | 401 for both | 3.5 |
| T-3.72 | API | `PATCH` | Wrong token, `HISTORY_TO_WORKFLOW_TOKEN`, `HISTORY_TO_REALTIME_TOKEN`, `Basic <token>` | 401 for each | 3.5 |
| T-3.73 | API | `PATCH` | No `Authorization` header | Part 1 browser behavior, including 400 for `actor: "workflow"` | 3.5 |
| T-3.74 | API | rate limit | Limit 2, three workflow `PATCH` calls | The third gets 429 | 3.5 |
| T-3.75 | API | other endpoints | Valid workflow token on `GET /requests`, `POST /requests`, `GET /requests/:id/events`, `POST /requests/:id/undo` | 403 for each, before the body is read | 3.5 |
| T-3.76 | API | other endpoints | Valid workflow token on `GET /health` | 200 | 3.5 |
| T-3.77 | API | other endpoints | Wrong token on `POST /requests` | Same response as in Part 1 | 3.5 |
| T-3.78 | Unit | history `loadConfig` | `WORKFLOW_TO_HISTORY_TOKEN` missing, blank, placeholder or 31 characters | Throws, naming the variable, no value. 32 characters accepted | 3.5 |
| T-3.79 | API | logs | Run T-3.64 to T-3.77 with a recording logger | No token in any log line or response | 3.5 |
| T-3.80 | Unit | `HttpWorkflowDelivery` | Fake `fetch` returns 202 | `true`. URL `<WORKFLOW_URL>/events`, Bearer `HISTORY_TO_WORKFLOW_TOKEN`, JSON body, `redirect: 'error'` | 3.7 |
| T-3.81 | Unit | `HttpWorkflowDelivery` | 200, 400, 401, 500, a rejection, a redirect error, no answer within 2 s (fake timers) | `false` for each, never throws | 3.7 |
| T-3.82 | Unit | Outbox | Two pending events, delivery returns `true` | Delivered in `seq` order, one at a time. Both ids in the delivered log | 3.7 |
| T-3.83 | Unit | Outbox | Delivery returns `false`, then `true` | Second attempt starts after exactly 5 s (fake timers). Not before | 3.7 |
| T-3.84 | Unit | Outbox | Delivery keeps returning `false`, and a new event is enqueued during the wait | Only one timer. The first event is retried before the new one is tried | 3.7 |
| T-3.85 | Unit | Outbox | Event log with three `request.created` events, one id in the delivered log, plus `request.updated` events | `start()` queues the other two, in `seq` order, and no update events | 3.7 |
| T-3.86 | API | outbox wiring | Create, update and undo | The delivery receives the created event only, once | 3.7 |
| T-3.87 | API | write with workflow down | Delivery never resolves, or returns `false` | `POST /requests` returns 201 with the same body as when delivery succeeds | 3.7 |
| T-3.88 | API | restart | Create while delivery returns `false`, then reopen the app on the same files | The event is delivered after the restart | 3.7 |
| T-3.127 | Unit | history title and assignee schemas | `U+001C` to `U+001F`, `U+0085`, NBSP and `U+FEFF` at both ends | Accepted. Only the characters that JavaScript's `trim()` removes are trimmed. The same list is used in T-3.128 | 3.5 |
| T-3.89 | API | crash | Event log holds a `request.created` event, the delivered log does not | `start()` delivers it | 3.7 |
| T-3.90 | Unit | `JsonlDeliveredLog` | A file with a partial last line and a corrupt middle line | Opens. Valid ids are kept. The skipped count is logged | 3.7 |
| T-3.91 | API | first Part 3 start | Event log from Part 2 with two `request.created` events, no delivered log | Both are delivered | 3.7 |
| T-3.92 | Unit | Outbox | `delivered.add` throws once | Logged. The event is delivered again and then recorded | 3.7 |
| T-3.93 | Unit | Outbox logs | Five failed attempts, then success | One failure line and one success line. No token | 3.7 |
| T-3.94 | Unit | history `loadConfig` | `WORKFLOW_URL` missing or not http(s), `HISTORY_TO_WORKFLOW_TOKEN` missing, placeholder or 31 characters | Throws, naming the variable, no value | 3.7 |
| T-3.95 | Unit | history `loadConfig` | Any two of the three tokens equal | Throws, naming both variables, no value | 3.7 |
| T-3.96 | Unit | history `loadConfig` | All three tokens valid and distinct | Returns all six values. Part 2 messages for `HISTORY_TO_REALTIME_TOKEN` unchanged | 3.7 |

### web

| ID | Level | Component | Case | Expected | Task |
|---|---|---|---|---|---|
| T-3.97 | Unit | `runListSchema` | Valid list, unknown field, bad status, `attempts` 4, non-UUID id | Valid passes. Each other case fails | 3.9 |
| T-3.98 | Unit | `HttpRunsClient` | Fake `fetch` returns a valid list | Calls `GET <NEXT_PUBLIC_WORKFLOW_URL>/runs`, with no `Authorization` header. Returns the runs | 3.9 |
| T-3.99 | Unit | `HttpRunsClient` | Network error, 500, invalid body | Throws `RunsError` for each | 3.9 |
| T-3.100 | Unit | `runsRefetchInterval` | A pending run, a running run, a request with no run first seen 10 s ago, the same request first seen 30 s ago, all runs finished | 2000, 2000, 2000, `false`, `false` | 3.9 |
| T-3.101 | Hook | `useRuns` | First fetch has a `running` run, the second has it `succeeded` (fake timers) | Refetches after 2 s, then stops | 3.9 |
| T-3.102 | Component | `RunStatus` | Runs for two requests with different statuses | Each request shows its own "Automation: <status>" as text | 3.9 |
| T-3.103 | Component | `RunStatus` | A request with no run | No run status for it | 3.9 |
| T-3.104 | Component | `RunStatusNotice` | `listRuns` rejects | "Run status unavailable" shown once. The request list still renders and edits still work | 3.9 |
| T-3.105 | Unit | `createRunsClient` | Not demo mode and no `NEXT_PUBLIC_WORKFLOW_URL` | Throws a setup error | 3.9 |
| T-3.106 | Contract | `runsClientContract` | `HttpRunsClient` with a fake `fetch` | Passes | 3.9 |
| T-3.107 | Unit | `engine.assignOnCall` | High and unassigned | Appends `request.updated` by `workflow` with `{ assignee: "on-call" }` | 3.10 |
| T-3.108 | Unit | `engine.assignOnCall` | Not high, already assigned, unknown id | 409, 409, 404. Nothing appended | 3.10 |
| T-3.109 | Unit | `DemoClient` | `createRequest` | `onCreated` listeners get `{ requestId, priority }` | 3.10 |
| T-3.110 | Unit | `DemoClient.assignOnCall` | High, unassigned | Saved to storage and posted on the channel | 3.10 |
| T-3.111 | Unit | `DemoRunsClient` | High priority create, fake timers | `pending` at 0 s, `running` with `attempts` 1 at 1 s, `succeeded` at 2 s. `assignOnCall` and `onAssigned` called once | 3.10 |
| T-3.112 | Unit | `DemoRunsClient` | Low priority create | Same timings. No `assignOnCall` call | 3.10 |
| T-3.113 | Unit | `DemoRunsClient` | `assignOnCall` resolves `'nothing_to_do'`, or rejects | Run `succeeded`. `onAssigned` not called | 3.10 |
| T-3.114 | Unit | `DemoRunsClient` | Runs exist | Nothing is written to `localStorage`. A new instance has no runs | 3.10 |
| T-3.115 | Contract | `runsClientContract` | `DemoRunsClient` with fake timers | Passes | 3.10 |
| T-3.116 | Component | demo page | Demo mode, create a high priority request, advance fake timers 2 s | The request shows `on-call` and "Automation: succeeded". No `fetch` call | 3.10 |
| T-3.118 | Unit | `runsRefetchInterval` | Failed fetch with `failureCount` 1, 2 and 10, `random` returning 0 and then 1 | 500, 1000 and 15 000 ms with 0. 1000, 2000 and 30 000 ms with 1. Never above 30 000 | 3.9 |
| T-3.119 | Hook | `useRuns` | A request with no run, `listRuns` always returns `[]` (fake timers) | Fetches every 2 s, and stops after 30 s. The request shows no run status | 3.9 |
| T-3.120 | Hook | `useRuns` | `listRuns` rejects three times, then resolves, with `random` returning 0 (fake timers) | Retries after 0.5 s, 1 s and 2 s. "Run status unavailable" is shown until the fourth fetch succeeds, then hidden | 3.9 |
| T-3.121 | Hook | `useRuns` | Polling has stopped, then a new request without a run appears in the list | Polling starts again at 2 s | 3.9 |
| T-3.117 | Component | demo second tab | A `request.updated` by `workflow` arrives on the channel | The assignment is shown. No run status for that request | 3.10 |
