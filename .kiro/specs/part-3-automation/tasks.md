# Tasks: Part 3 Automation

Derived from the approved `design.md` and `requirements.md`. Batches and task numbers are those of `SPEC.md` section 2. If this file and `SPEC.md` disagree, `SPEC.md` wins.

Notation:
- **Req** lists requirement criteria, for example R7.13 is Requirement 7, criterion 13.
- **Tests** lists the test spec IDs from `design.md` sections 3 and 4. Each ID is in exactly one task. Each test name starts with its ID, and in Python follows `test_`, for example `test_T_3_1_...`.
- An F row is covered by the T tests of the same task. Where an F row needs several services running, the task's Verify step also checks it by hand.
- **Commits** gives the commit types and scopes in order.

## Before B9

- `SPEC.md` pull request #22 (`forbidden` and `precondition_failed` in the error table) is merged into `main`. B9 does not start until it is. The 429 retries and the `PROGRESS.md` line limit are already in `main` from #20.

## How to work each task

These steps come from `SPEC.md` sections 1 and 14 and apply to every task.

1. Write the failing tests listed for the task. Run them and confirm they fail for the expected reason.
2. Write the least code that makes them pass. Run only the affected tests while working.
3. Tick the task here only after its tests or verification pass. Update `PROGRESS.md` (25 lines at most while it holds the Part 4 list). Commit and push to the batch branch.
4. When the batch is done, run the full unit suite of every package, including `.venv/bin/pytest` in `services/workflow`, then open one pull request into `main`. Stop.

These rules apply throughout: R1.8 (no `eval`, no paths or commands from input), R14.1 and R14.2 (service boundaries), R11.2 (no server data in Zustand or `useState`), R15.1-R15.4 (test locations, no fixed sleeps, test IDs, strict TypeScript with no `any`), and `SPEC.md` section 11 (accessibility).

## B9: Workflow engine

Branch: `b9-workflow-engine`. All code is in `services/workflow/`, except `.gitignore` and `ci.yml` in task 3.1.

`__main__.py` is added in task 3.6, not in B9 (design 2.3). Until then `workflow` runs only inside tests.

- [x] 3.1 Pure state machine, `pending` > `running` > `succeeded` or `failed`
  - `chore(repo)`: `.gitignore` adds `services/workflow/.venv/`, `services/workflow/data/`, `__pycache__/`, `.pytest_cache/` and `.coverage`.
  - `chore(workflow)`: in a fresh `.venv`, install the runtime and dev packages in design 2.3 and generate `requirements.txt` and `requirements-dev.txt` with `pip freeze`, every line pinned with `==`. Check the versions on PyPI before using their APIs. Add `pytest.ini` (`pythonpath = src`, `testpaths = tests`), `.env.example` with `WEB_ORIGIN`, `HISTORY_URL` and the two tokens as placeholders, the `src/workflow/` package with its layer folders, and T-3.1.
  - `chore(repo)`: extend the existing `test` job in `.github/workflows/ci.yml` with the Python steps in design 2.19. Check the current major tag of `actions/setup-python` before adding it. Do not change the Node steps.
  - `domain/run.py`: `Run`, `ALLOWED` and `transition()`, as in design 2.4.
  - `config/load_config.py` gets the `Config` dataclass only. `load_config()` comes in 3.4. `routes/create_app.py` takes a `Config` from the start, with the security headers middleware, `GET /health`, docs pages turned off, and the `ApiError` handlers for 404 and 500. Tests build `Config` with generated tokens.
  - Verify (`chore` commits): a fresh `.venv` installs from `requirements-dev.txt`. `.venv/bin/pytest` passes. `git status` is clean after a test run. `.env.example` has placeholders only. The B9 pull request's `test` job runs pytest and passes.
  - Commits: `chore(repo)` for `.gitignore`, `chore(workflow)` for the package setup with T-3.1, `chore(repo)` for CI, then `test(workflow)`, `feat(workflow)`
  - Tests: T-3.1, T-3.2, T-3.3, T-3.4, T-3.5, T-3.6
  - Req: R1.1-R1.3, R1.5-R1.7, R1.9-R1.12, R2.1-R2.5, R2.7, R2.8, R15.8

- [x] 3.2 Retry with exponential backoff, stopping after 3 attempts (fake clock)
  - `domain/retry.py`: the outcome types and the pure `decide()` in design 2.7, with waits of 1 and 2 seconds and the 30-second `Retry-After` maximum. `classify()` comes in 3.6.
  - `services/handlers.py`: the `Handler` protocol. `services/runner.py`: `Runner(store, handlers, sleep, logger)` with the loop in design 2.7. `attempts` is saved before each handler call. No handler that applies means `no_rule` and `attempts` 1.
  - `repositories/run_store.py`: the `RunStore` protocol. Tests use an in-memory fake and a fake `sleep` that records each wait.
  - Commits: `test(workflow)`, `feat(workflow)`
  - Tests: T-3.7 to T-3.16
  - Req: R3.1, R3.2, R3.4 (maximum), R3.6-R3.11, R3.14 (backoff waits), R4.9, R8.10, R8.11 (clock)

- [x] 3.3 Runs are stored in SQLite, and unfinished runs resume after a restart
  - `SqliteRunStore` with the table, queries and methods in design 2.8. Parameterised queries only. `event_json` stores the validated event.
  - `create_app` gets `db_path`, defaulting to `services/workflow/data/runs.sqlite3`, and creates the folder if missing. Tests use `tmp_path`.
  - `TaskScheduler` in `services/runner.py`. The FastAPI lifespan schedules every unfinished run at startup and cancels the tasks on shutdown. The runner loop handles a resumed `pending` run, a run under 3 attempts and a run at 3 attempts.
  - Commits: `test(workflow)`, `feat(workflow)`
  - Tests: T-3.17 to T-3.24, T-3.122 to T-3.126
  - Req: R2.6, R4.1-R4.8, R4.10, R4.11

- [x] 3.4 `POST /events` requires the service token, checked before the body is read, validates the event, and creates one run even if the same event id arrives twice
  - `load_config()` as in design 2.5: four required variables, `HISTORY_URL` http or https, the placeholder and 32-character checks, and distinct tokens. Errors name variables only. `config/env_file.py` as in design 2.3.
  - `routes/auth.py`: exact `Bearer <token>` parsing, SHA-256 of both tokens, `hmac.compare_digest`. `routes/read_body.py`: the 10 KB limit on `Content-Length` and on the streamed body.
  - `domain/event.py`: `CreatedEvent`, strict, with `extra="forbid"`, as in design 2.6.
  - `POST /events` takes the raw request and checks token (401), size (413), then content type and `CreatedEvent` (400). It calls `insert_if_new` and schedules only a new run. 202 for a new or repeated event.
  - Error handlers complete the table in design 2.6: `RequestValidationError` becomes 400, Starlette's 404 and 405 become 404 `not_found`. Headers and bodies are never logged.
  - Commits: `test(workflow)`, `feat(workflow)`
  - Tests: T-3.25 to T-3.44
  - Req: R5.1-R5.6, R5.7 (config), R5.8-R5.12, R6.1-R6.10, R13.1 (`workflow`), R13.2-R13.5, R13.7 (`workflow`), R13.9 (`workflow`)

## B10: Connect the services

Branch: `b10-connect-services`

- [x] 3.5 `history` identifies the `workflow` caller by its token and enforces its permissions
  - `loadConfig` requires `WORKFLOW_TO_HISTORY_TOKEN`, with the placeholder and 32-character checks. The Part 2 `token()` check becomes `token(name, value)`, with the same messages for `HISTORY_TO_REALTIME_TOKEN`.
  - `routes/auth.ts`: exact `Bearer <token>` parsing and SHA-256 with `crypto.timingSafeEqual`. The caller identity middleware in design 2.10 replaces the Part 1 `Authorization` check on `PATCH`, in the same place.
  - `routes/schemas.ts` adds `workflowUpdateBody`. `domain/errors.ts` adds `ForbiddenError` and `PreconditionFailedError`, mapped to 403 `forbidden` and 409 `precondition_failed` in `apiError.ts`.
  - `TrackerService.updateAsWorkflow` in the write queue: lookup (404), permission (403), precondition (409), no-op check, then append with `actor: 'workflow'`, which also publishes to `realtime`.
  - `services/history/.env.example` adds `WORKFLOW_TO_HISTORY_TOKEN` as a placeholder. `tests/support.ts` passes a generated token.
  - The Part 1 and Part 2 `history` suites must still pass unchanged, apart from `tests/support.ts`. T-1.36 and T-1.96 send `Bearer anything`, which is a wrong token, so they still get 401.
  - Commits: `test(history)`, `feat(history)`
  - Tests: T-3.64 to T-3.79
  - Req: R7.1-R7.20, R13.1 (`history`, `WORKFLOW_TO_HISTORY_TOKEN`)

- [x] 3.6 The high priority rule calls `history` to assign `on-call`, and handles 409
  - `domain/event.py` adds `AssignedEvent`. `domain/retry.py` adds `classify()` with the table in design 2.7, including the `Retry-After` parsing.
  - `services/history_client.py`: the `HistoryClient` protocol and `HttpHistoryClient` with `base_url=HISTORY_URL`, a 5-second timeout and `follow_redirects=False`. Tests use `httpx.MockTransport`.
  - `services/handlers.py` adds `HighPriorityHandler`. `create_app` builds the runner with `[HighPriorityHandler(...)]` and an `HttpHistoryClient`, unless tests pass their own.
  - Add `__main__.py`: read `.env`, `load_config(environ)`, then `uvicorn.run` on `127.0.0.1:8000`. On a config error, print the message and exit with code 1.
  - README, as in design 2.15: `workflow` in the packages table, Python setup, copying `services/workflow/.env.example`, and `.venv/bin/python -m workflow`.
  - Verify: `.venv/bin/python -m workflow` listens on `127.0.0.1:8000`. With a missing, placeholder or short token it exits with code 1 and names the variable only. `curl -i -X POST http://127.0.0.1:8000/events` returns 401. With `history` and `workflow` running and matching tokens, a high priority `request.created` event posted to `/events` with the token gets the request assigned to `on-call` by `workflow` (F-3.1), and Undo in `web` returns it to unassigned (F-3.9).
  - Commits: `test(workflow)`, `feat(workflow)`, then `docs(repo)` for the README
  - Tests: F-3.1, F-3.2, F-3.3, F-3.9, T-3.45 to T-3.57
  - Req: R1.4, R3.3, R3.5, R3.12, R3.13, R3.14 (timeout), R5.7 (startup), R8.1-R8.9, R8.11 (HTTP client)

- [x] 3.7 Persistent outbox that delivers `request.created` to `workflow` and retries until it gets a 202
  - `loadConfig` requires `WORKFLOW_URL` (http or https) and `HISTORY_TO_WORKFLOW_TOKEN`, with the placeholder and 32-character checks, and then checks that all three tokens differ.
  - Add `WorkflowDelivery`, `HttpWorkflowDelivery` (`redirect: 'error'`, 2-second abort, status only), `DeliveredLog`, `JsonlDeliveredLog` and `Outbox`, as in design 2.11.
  - `TrackerService` takes the outbox as a fifth argument and enqueues each `request.created` event after the append and the publish. `AppOptions` gets a required `delivery`, and optional `deliveredFile` and `timers`. `createApp` starts the outbox. `server.ts` passes an `HttpWorkflowDelivery`. `tests/support.ts` passes a recording delivery.
  - `services/history/.env.example` adds `WORKFLOW_URL` and `HISTORY_TO_WORKFLOW_TOKEN` as placeholders, with comments naming the `.env` file that must hold the same value.
  - README, as in design 2.15: the three `history` variables, matching and distinct tokens, saving with `workflow` stopped, catching up after a restart, and older requests assigned on the first start.
  - Verify: follow the README from a fresh clone with all four `.env` files. Stop `workflow`, create a high priority request, start `workflow`: the request is assigned to `on-call` within about 5 seconds (F-3.5). Create, edit and undo with `workflow` stopped (F-3.4).
  - Commits: `test(history)`, `feat(history)`, then `docs(repo)` for the README
  - Tests: F-3.4, F-3.5, F-3.6, T-3.80 to T-3.96
  - Req: R9.1-R9.17, R13.1 (`history`, all three), R13.6, R13.7 (`history`), R13.8, R13.9 (`history`), R14.3-R14.5, R14.7

## B11: Show it in the UI

Branch: `b11-run-status-ui`

- [x] 3.8 `GET /runs` with CORS limited to the `web` origin
  - `GET /runs` returns every run in creation order with exactly the five `Run` fields. No token, no parameters.
  - Add `CORSMiddleware` for `WEB_ORIGIN`, `GET` only, and the preflight error rewrite, in the middleware order of design 2.3.
  - Commits: `test(workflow)`, `feat(workflow)`
  - Tests: T-3.58 to T-3.63
  - Req: R10.1-R10.6, R10.10

- [x] 3.9 `web` shows run status on each request, validating the response
  - `web/.env.example` adds `NEXT_PUBLIC_WORKFLOW_URL` as a placeholder.
  - Add the workflow feature as in design 2.12: `runSchema`, `runListSchema`, `RunsClient`, `RunsError`, `HttpRunsClient`, `createRunsClient`, `RunsClientProvider`, `runsRefetchInterval`, `useRuns`, `RunStatus`, `RunStatusNotice` and the shared `runsClientContract`.
  - Export `backoff` from the realtime feature's `index.ts`. `RequestList` gets the optional `extra` prop, and `page.tsx` passes `RunStatus` through it and mounts `RunStatusNotice`. `Providers` creates the runs client once.
  - Verify: with all four processes running, stop `workflow`: "Run status unavailable" is shown and the list still works (F-3.8). Start it again: run status comes back without a refresh (F-3.15).
  - Commits: `test(web)`, `feat(web)`
  - Tests: F-3.7, F-3.8, F-3.15, T-3.97 to T-3.106, T-3.118 to T-3.121
  - Req: R10.7-R10.9, R11.1-R11.13, R14.6

- [x] 3.10 Mock workflow in demo mode
  - `engine.assignOnCall`, and `DemoClient.onCreated` and `DemoClient.assignOnCall`, as in design 2.13. Export `DemoClient` from the requests feature's `index.ts`.
  - `DemoRunsClient` with injected `setTimer` and `newId`, `stepMs` 1000, runs in memory only. `createRunsClient` returns it in demo mode. `Providers` passes the `DemoClient` and an `onAssigned` that invalidates the requests and events queries.
  - README, as in design 2.15: Part 3 described as built, demo runs kept in memory only, and other demo tabs not showing run status listed under known limitations.
  - Verify the README: Part 3 is listed as built, each statement matches behavior that exists, and the demo limitation is listed.
  - Commits: `test(web)`, `feat(web)`, then `docs(repo)` for the README
  - Tests: F-3.10, F-3.11, F-3.12, T-3.107 to T-3.117
  - Req: R12.1-R12.13, R16.3

## Part 3 completion

The agent ticks these only after they pass. The user checks are ticked only by the user.

- [x] All tests pass, none skipped, in every package (R15.5)
  - Evidence: Part 3 senior review report, given by the user (the report is not in the repo). Tests passed with none skipped after the fixes in PR #25: `history` 223, `workflow` 216, `realtime` 98, `web` 357.
- [x] `workflow` coverage reported against the 80% target, including bad tokens, duplicates, retries and restarts. If it is below target, list the important untested behavior and ask before writing more tests (R15.6)
  - Evidence: Part 3 senior review report, given by the user (the report is not in the repo). Statements: `workflow` 96%, `history` domain 100%, `history` API 97 to 100%, `realtime` 88.7%, `web` 96.5%. All are above the 80% target.
- [x] `npm audit` run in each Node package and `.venv/bin/pip-audit -r requirements.txt` in `services/workflow`, with the results reported and no automatic upgrades (R15.7)
  - Evidence: Part 3 senior review report, given by the user (the report is not in the repo). `npm audit` found 0 vulnerabilities in `history`, `realtime`, `web` and the root. `pip-audit` found none.
- [x] Senior review of the B9, B10 and B11 pull requests complete, as in `SPEC.md` section 13 (R16.1)
  - Evidence: Part 3 senior review report, given by the user (the report is not in the repo). The review covered B9, B10 and B11. Its findings were fixed in PR #25.
- [x] User check: with all four processes running, a new high priority request is assigned to `on-call` with no user action (F-3.13, R16.2)
  - Evidence (reported by the user): covered by the CI end-to-end test F-4.8, which passes in the `e2e` job. The user confirmed the green run.
- [x] User check: on the live demo link, a high priority request is assigned to `on-call` and its run shows succeeded (F-3.14)
  - Evidence: Checked by the user on the live demo link: a high priority request was assigned to `on-call` and its run showed succeeded.
