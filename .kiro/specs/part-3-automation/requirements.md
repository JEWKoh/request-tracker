# Requirements: Part 3 Automation

## Introduction

Part 3 makes high priority requests assign themselves to `on-call`. It covers batches B9-B11 and tasks 3.1-3.10 of `SPEC.md`.

Part 3 adds the `workflow` service, connects `history` to it in both directions, and makes `web` show run status. In demo mode, `web` mocks `workflow`. Running all four processes with one command, integration tests, the status bar, Playwright tests and the final README belong to Part 4 and are not covered here.

`SPEC.md` is the master spec. If this document and `SPEC.md` disagree, `SPEC.md` wins and the conflict must be raised before building.

Each requirement lists its source: the `SPEC.md` tasks and sections it comes from. Where `SPEC.md` left a point open, the source also says "user decision", for the decisions made while these requirements were reviewed.

## Glossary

- **history:** the Node, TypeScript and Express service on port 3001. Source of truth for requests and their events.
- **realtime:** the Node, TypeScript and ws service on port 3002, built in Part 2.
- **workflow:** the Python and FastAPI service on port 8000. Runs automated rules on new requests and stores runs in SQLite.
- **web:** the Next.js (App Router) app on port 3000.
- **Event:** an immutable record of a change, as defined in `SPEC.md` section 5.
- **Run:** one execution of the workflow rules for one `request.created` event, with `id`, `eventId`, `requestId`, `status` and `attempts`, as defined in `SPEC.md` section 5.
- **Unfinished run:** a run whose status is `pending` or `running`.
- **Attempt:** one try at a run's work. A run has at most 3.
- **High priority rule:** the rule that assigns a new `high` priority request to `on-call`.
- **Outbox:** the persistent list in `history` of `request.created` events not yet accepted by `workflow`.
- **Service token:** a secret sent as `Authorization: Bearer <token>` on an internal call.
- **Workflow token:** `WORKFLOW_TO_HISTORY_TOKEN`, which identifies `workflow` to `history`.
- **Token placeholder:** the value `replace-with-a-long-random-value` used in `.env.example` files.
- **Demo mode:** `web` built with `NEXT_PUBLIC_DEMO=true`.
- **ApiError:** the error body `{ error: { code, message } }` used by every non-2xx response.

## Requirements

### Requirement 1: workflow package setup

**User story:** As a developer, I want `workflow` set up as its own package, so that it can be built, started and tested on its own.

Source: task 3.1; sections 3, 5 (workflow, Configuration), 7, 9, 10, 14 (Hallucination), 15; user decision (Python tooling).

#### Acceptance criteria

1. THE `workflow` service SHALL be a separate package in `services/workflow/` with its own dependency manifest.
2. THE `workflow` service SHALL use Python 3, FastAPI, Uvicorn, httpx and Pydantic, and its tests SHALL use pytest and pytest-cov.
3. THE `workflow` package SHALL have its own `.env.example` with placeholders only, listing `WEB_ORIGIN`, `HISTORY_URL`, `HISTORY_TO_WORKFLOW_TOKEN` and `WORKFLOW_TO_HISTORY_TOKEN`.
4. THE `workflow` service SHALL listen on port 8000 and SHALL bind to `127.0.0.1` by default.
5. WHEN `GET /health` is called, THE `workflow` service SHALL return 200 with only `{ "status": "ok" }`.
6. THE `workflow` service SHALL add security headers with FastAPI middleware.
7. THE `workflow` code SHALL be organised by layer, with only the layers it needs, as in `SPEC.md` section 10.
8. THE `workflow` code SHALL not use `eval`, and SHALL not build file paths or shell commands from input.
9. THE `workflow` runtime dependencies SHALL be listed in `requirements.txt`, and its test and audit tools (pytest, pytest-cov and pip-audit) in `requirements-dev.txt`.
10. Both files SHALL be generated with `pip freeze` in a fresh virtual environment, so that every package, including transitive dependencies, is pinned to an exact version. Both files SHALL be committed.
11. THE `workflow` packages SHALL be installed into a virtual environment in `services/workflow/.venv/`, which SHALL be gitignored.
12. THE `workflow` package SHALL have no Python type checker.

### Requirement 2: Run state machine

**User story:** As the owner of `workflow`, I want run status changed only by a pure state machine, so that every run follows the same rules and they are easy to test.

Source: task 3.1; sections 5 (Data), 6; user decision (transitions).

#### Acceptance criteria

1. THE run state machine SHALL be a pure function, with no storage, network or clock access.
2. THE run state machine SHALL use only the statuses `pending`, `running`, `succeeded` and `failed`.
3. WHEN a run is created, THE run status SHALL be `pending`.
4. THE run state machine SHALL move a run from `pending` to `running`, and from `running` to `succeeded` or `failed`.
5. THE `succeeded` and `failed` statuses SHALL be final.
6. THE run state machine SHALL be the only owner of run status, and run status SHALL be persisted in SQLite (Requirement 4).
7. A run SHALL stay `running` between attempts, and SHALL never return to `pending`.
8. IF a transition other than those in criterion 4 is requested, THEN THE run state machine SHALL raise an error and SHALL not change the run.

### Requirement 3: Retry with backoff

**User story:** As a user, I want `workflow` to retry when `history` is briefly unavailable, so that a short outage does not leave a high priority request unassigned.

Source: task 3.2; section 5 (workflow); user decisions (429, `Retry-After`, already assigned, timeouts, `attempts`).

The 429 rule needs the `SPEC.md` section 5 change in pull request #20. That pull request must be merged before building.

#### Acceptance criteria

1. THE `workflow` service SHALL make at most 3 attempts per run in total.
2. WHEN an attempt fails with a network error or a 5xx response, THE `workflow` service SHALL retry, waiting 1 second before the second attempt and 2 seconds before the third.
3. WHEN an attempt gets 429 from `history`, THE `workflow` service SHALL retry it like a 5xx response, and SHALL not fail the run at once.
4. WHEN a 429 response has a `Retry-After` header whose value is a whole number of seconds, THE `workflow` service SHALL wait that many seconds before the next attempt, in place of the normal backoff wait, but never longer than a maximum. `design.md` sets the maximum.
5. IF a 429 response has no `Retry-After` header, or its value is not a whole number of seconds, such as an HTTP date, THEN THE normal backoff wait SHALL apply.
6. A 429 SHALL count as an attempt, so the limit of 3 attempts in criterion 1 still applies.
7. IF the third attempt fails with a network error, a 5xx response or 429, THEN THE run SHALL become `failed`.
8. WHEN `history` returns 409, including when the request is already assigned, THE `workflow` service SHALL treat it as nothing to do, and THE run SHALL become `succeeded`, with no further action.
9. IF `history` returns any 4xx other than 409 and 429, THEN THE run SHALL become `failed` at once, with no retry.
10. THE run's `attempts` SHALL equal the number of attempts made. `attempts` SHALL go up by one when an attempt starts, and SHALL never be reset.
11. WHEN a run finishes without calling `history`, because no rule applies, its `attempts` SHALL be 1.
12. EACH call from `workflow` to `history` SHALL have a fixed timeout. `design.md` sets the value.
13. IF a call times out, THEN THE `workflow` service SHALL treat it as a network error and retry it under criterion 2.
14. THE retry waits, including a `Retry-After` wait, and the timeout SHALL be tested with an injected fake clock, with no fixed sleeps.

### Requirement 4: Run persistence and resume

**User story:** As a user, I want a run to continue after `workflow` restarts, so that a restart never loses work.

Source: task 3.3; sections 3, 5 (history, Persistence), 6, 7; user decisions (resume, SQLite path).

#### Acceptance criteria

1. THE `workflow` service SHALL store runs in SQLite.
2. THE `workflow` service SHALL use parameterised queries for all SQLite access.
3. WHEN a run's status or `attempts` changes, THE `workflow` service SHALL persist the change.
4. WHEN `workflow` starts, THE `workflow` service SHALL resume every unfinished run.
5. WHEN an unfinished run with fewer than 3 attempts is resumed, THE `workflow` service SHALL start its next attempt straight away, with no backoff wait, keeping its stored `attempts`.
6. WHEN an unfinished run that already has 3 attempts is resumed, THE run SHALL become `failed`, with no further call.
7. A resumed attempt MAY repeat a call that `history` already applied. That call gets 409 and the run succeeds (Requirement 3, criterion 8).
8. THE `workflow` service SHALL be the only component that reads or writes its SQLite database.
9. THE run storage SHALL be injected into the business logic behind an interface.
10. THE SQLite file path SHALL be passed to the app factory, and not read from an environment variable. The default SHALL be `services/workflow/data/runs.sqlite3`, and `services/workflow/data/` SHALL be gitignored.
11. THE `workflow` tests SHALL use a temporary database file, and never the default one.

### Requirement 5: Zero trust on the history to workflow link

**User story:** As the owner of `workflow`, I want only `history` to be able to send events, so that nobody else can start runs.

Source: task 3.4; sections 4 (Who may call what, rules 1, 2, 5, 6, 7), 5 (workflow, Configuration), 7.

#### Acceptance criteria

1. THE `workflow` service SHALL accept `POST /events` only with `Authorization: Bearer <token>` where the token equals `HISTORY_TO_WORKFLOW_TOKEN`.
2. IF the `Authorization` header is missing, malformed or holds a wrong token, THEN THE `workflow` service SHALL return 401 `unauthorized` and SHALL not create a run.
3. IF the request carries any token other than `HISTORY_TO_WORKFLOW_TOKEN`, including `WORKFLOW_TO_HISTORY_TOKEN` or `HISTORY_TO_REALTIME_TOKEN`, THEN THE `workflow` service SHALL return 401 `unauthorized`.
4. THE `workflow` service SHALL check the token before the body is read, so a missing or wrong token returns 401 even when the body is invalid.
5. THE `workflow` service SHALL compare tokens in constant time with `hmac.compare_digest`.
6. THE `workflow` service SHALL grant nothing because of where a request comes from. Running on localhost or sending a given `Origin` header SHALL not replace the token check.
7. IF `HISTORY_TO_WORKFLOW_TOKEN`, `WORKFLOW_TO_HISTORY_TOKEN`, `HISTORY_URL` or `WEB_ORIGIN` is not configured, THEN THE `workflow` service SHALL refuse to start.
8. IF the token check cannot be performed, THEN THE `workflow` service SHALL reject the request.
9. THE `workflow` service SHALL have no dev bypass flag for the token check.
10. THE `workflow` service SHALL receive only `HISTORY_TO_WORKFLOW_TOKEN` and `WORKFLOW_TO_HISTORY_TOKEN`, and no other service token.
11. THE `workflow` service SHALL never include a token in a log, a response or an error message.
12. THE `workflow` tests SHALL generate their own tokens, and SHALL cover a missing token, a wrong token and another link's token.

### Requirement 6: Event validation and one run per event

**User story:** As the owner of `workflow`, I want every received event validated and processed once, so that a bad or repeated delivery never causes a wrong or duplicate run.

Source: task 3.4; sections 4 (rule 5), 5 (Data, error table, workflow), 7; user decisions (repeated event, check order and errors).

#### Acceptance criteria

1. THE `workflow` service SHALL validate every `POST /events` body with Pydantic using `extra="forbid"`, against the `Event` contract in `SPEC.md` section 5, even though `history` has already validated it.
2. IF the body is malformed JSON, has unknown fields or wrong types, or is not an `Event` of type `request.created`, THEN THE `workflow` service SHALL return 400 `invalid_request` and SHALL not create a run.
3. IF the body is larger than 10 KB, THEN THE `workflow` service SHALL return 413 `payload_too_large`.
4. WHEN a valid `request.created` event is received with the correct token, THE `workflow` service SHALL create a `pending` run for it and return 202.
5. WHEN a valid event with an `id` that already has a run is received with the correct token, THE `workflow` service SHALL return 202 again and SHALL not create a second run, so that the outbox in `history` stops retrying it. The existing run SHALL be kept unchanged, even if the repeated event's other fields differ.
6. THE `workflow` service SHALL use the `ApiError` body for every non-2xx response, including validation errors and errors raised before a route runs.
7. IF an unexpected error occurs, THEN THE `workflow` service SHALL return 500 `internal_error` with a generic message and no stack trace, file path or error text in the body, and SHALL log the real error on the server only.
8. THE `workflow` service SHALL check `POST /events` in this order: token (401), body size (413), body validation (400). This order SHALL have a test.
9. THE `workflow` service SHALL return 400 `invalid_request` for every validation failure, and SHALL never return FastAPI's default 422.
10. IF a request matches no route, or uses a method a route does not support, THEN THE `workflow` service SHALL return 404 `not_found`, and the message SHALL not repeat the requested path.

### Requirement 7: Zero trust on the workflow to history link

**User story:** As the owner of `history`, I want `workflow` limited to one narrow write, so that a leaked or misused workflow token can do almost nothing.

Source: task 3.5; sections 4 (Who may call what, rules 1-7), 5 (error table, history, Configuration); user decisions (already assigned, rate limit, other endpoints, 403 before 409).

#### Acceptance criteria

1. THE `history` service SHALL identify `workflow` only by `Authorization: Bearer <token>` where the token equals `WORKFLOW_TO_HISTORY_TOKEN`.
2. THE `history` service SHALL compare tokens in constant time with `crypto.timingSafeEqual`.
3. THE token check SHALL replace the Part 1 rejection of any `Authorization` header on `PATCH`, at the same point in the check order: after the rate limit and before the body is read.
4. IF a `PATCH` carries an `Authorization` header with a missing, malformed or wrong token, including `HISTORY_TO_WORKFLOW_TOKEN` or `HISTORY_TO_REALTIME_TOKEN`, THEN THE `history` service SHALL return 401 `unauthorized` before the body is read.
5. WHEN a `PATCH` has no `Authorization` header, THE `history` service SHALL handle it as a browser edit, with the Part 1 rules unchanged.
6. WHEN a `PATCH` carries the workflow token, THE `history` service SHALL accept only the body `{ changes }`, and SHALL reject any other field with 400 `invalid_request`.
7. WHEN a `PATCH` carries the workflow token, THE only permitted write SHALL be `changes` equal to `{ assignee: "on-call" }`.
8. IF the workflow token is used to change any other field, or to set `assignee` to any value other than `on-call`, THEN THE `history` service SHALL return 403 `forbidden`.
9. IF a valid workflow token is sent to any `history` endpoint other than `PATCH /requests/:id` and `GET /health`, THEN THE `history` service SHALL return 403 `forbidden` before the body is read.
10. ON endpoints other than `PATCH /requests/:id`, a missing, wrong or other link's token SHALL be handled as in Part 1. Whether those return 401 is left to the Part 4 hardening item.
11. IF the permitted write targets a request that is not currently `high` priority, or not currently unassigned, THEN THE `history` service SHALL return 409 `precondition_failed` and SHALL append no event. This includes a request already assigned to `on-call`.
12. WHEN a `PATCH` carries the workflow token, THE `history` service SHALL run the precondition check in criterion 11 before the no-op check, so a request already assigned to `on-call` gets 409 and never 400 for a no-op.
13. THE `history` service SHALL check a `PATCH` in this order: rate limit (429), `Authorization` header (401), body size (413), body validation (400), lookup (404), permission (403), precondition (409). On the workflow token path, the no-op check comes after the 409 check. This order SHALL have a test.
14. THE `workflow` caller SHALL not be exempt from the `history` rate limit. A `PATCH` with the workflow token that exceeds it SHALL get 429 like any other write.
15. WHEN the permitted write succeeds, THE `history` service SHALL append a `request.updated` event with `actor` set to `workflow`, return 200 with the event, and publish it to `realtime` as in Part 2.
16. THE `history` service SHALL set `actor` to `workflow` only for the workflow token. A browser SHALL still be rejected with 400 when it sends `actor: "workflow"`.
17. THE `history` service SHALL grant nothing because of where a request comes from.
18. IF `WORKFLOW_TO_HISTORY_TOKEN` is not configured, THEN THE `history` service SHALL refuse to start. There SHALL be no dev bypass flag.
19. THE `history` service SHALL never include a token in a log, a response or an error message.
20. THE `history` tests SHALL generate their own tokens, and SHALL cover a missing token, a wrong token, another link's token, each 403 case and each 409 case, including a request already assigned to `on-call`.

### Requirement 8: High priority rule

**User story:** As a user, I want a new high priority request assigned to `on-call` without my action, so that urgent work always has an owner.

Source: task 3.6; sections 4 (rules 1, 2, 3, 5), 5 (workflow, Configuration), 9; user decisions (invalid response, redirects).

#### Acceptance criteria

1. WHEN a run is for a `request.created` event with `priority` `high`, THE `workflow` service SHALL call `PATCH /requests/:id` on `history` with the body `{ changes: { assignee: "on-call" } }`.
2. WHEN a run is for a `request.created` event with any other priority, THE run SHALL become `succeeded` with no call to `history`.
3. THE `workflow` service SHALL send `Authorization: Bearer <WORKFLOW_TO_HISTORY_TOKEN>` on every call to `history`.
4. THE `workflow` service SHALL send `WORKFLOW_TO_HISTORY_TOKEN` only to `history`, at `HISTORY_URL`, and to no other service.
5. THE `workflow` service SHALL take the `history` address from `HISTORY_URL` in its config, and never from a request or an event.
6. WHEN `history` returns 409, THE `workflow` service SHALL treat it as nothing to do and mark the run succeeded (Requirement 3).
7. THE `workflow` service SHALL validate the `history` response on receipt.
8. IF a 200 response from `history` fails validation, THEN THE run SHALL become `failed` at once, with no retry, and THE `workflow` service SHALL log the failure without any token.
9. THE `workflow` service SHALL not follow redirects on calls to `history`. IF `history` answers with a 3xx, THEN THE run SHALL become `failed` at once, with no retry.
10. THE high priority rule SHALL be a handler, so that a new rule can be added as a new handler without editing the runner.
11. THE HTTP client and clock SHALL be injected into the business logic behind interfaces.

### Requirement 9: Outbox from history to workflow

**User story:** As a user, I want every new request to reach `workflow` even if `workflow` was down when I created it, so that automation catches up after an outage.

Source: task 3.7; sections 3 (Microservice rules), 4 (rules 1, 2, 6, 7), 5 (history, Persistence, Configuration), 17 (steps 8 and 9); user decisions (outbox storage, backlog, redirects).

#### Acceptance criteria

1. WHEN `history` appends a `request.created` event, THE `history` service SHALL record it as pending delivery in a persistent outbox.
2. THE `history` service SHALL deliver only `request.created` events to `workflow`, at `POST /events` on `WORKFLOW_URL`.
3. THE `history` service SHALL send `Authorization: Bearer <HISTORY_TO_WORKFLOW_TOKEN>` on every delivery, and SHALL send that token only to `workflow`.
4. THE `history` service SHALL take the `workflow` address from `WORKFLOW_URL` in its config, and never from a request.
5. A delivery SHALL stay pending until `workflow` answers 202.
6. WHILE a delivery is pending, THE `history` service SHALL retry it every 5 seconds.
7. THE pending deliveries SHALL survive a restart of `history`, including a crash straight after the event was persisted.
8. IF `workflow` is down, unreachable, slow or returns an error, THEN THE `history` write SHALL still succeed, with the same status and body as when delivery succeeds, and SHALL not wait for the delivery.
9. IF `WORKFLOW_URL` or `HISTORY_TO_WORKFLOW_TOKEN` is not configured, THEN THE `history` service SHALL refuse to start. There SHALL be no dev bypass flag.
10. THE outbox retry SHALL be tested with an injected fake clock, with no fixed sleeps.
11. THE Part 2 publish to `realtime` SHALL not change in Part 3.
12. THE `history` service SHALL record each delivered event id in its own JSONL file. Its path SHALL be passed to the app factory, next to the event log in the gitignored `services/history/data/`.
13. A delivery SHALL be pending when its `request.created` event is in the event log and its id is not in the delivered file. Nothing else SHALL be written before `history` responds to the write.
14. THE `history` service SHALL deliver one event at a time, in `seq` order.
15. WHEN Part 3 first starts on an existing event log, THE `history` service SHALL deliver every `request.created` event written before Part 3. As a result, older requests that are still high priority and unassigned SHALL be assigned to `on-call` by `workflow`.
16. THE outbox SHALL not follow redirects. A 3xx answer SHALL count as not delivered, and SHALL be retried like any other answer that is not 202.
17. THE time between two delivery attempts for the same event SHALL have a maximum. `design.md` sets it.

### Requirement 10: Zero trust on the web to workflow link

**User story:** As the owner of `workflow`, I want browsers able to read run status and nothing else, so that the browser link cannot be used to change anything.

Source: tasks 3.8, 3.9; sections 3 (Microservice rules), 4 (Who may call what, rules 2 and 7, Rules between components in web), 5 (workflow, Configuration), 7; user decision (`GET /runs` shape).

#### Acceptance criteria

1. WHEN `GET /runs` is called, THE `workflow` service SHALL return 200 with a `Run[]`.
2. THE `GET /runs` endpoint SHALL be read only, SHALL need no token, and SHALL treat every caller as an untrusted browser.
3. THE `workflow` service SHALL allow CORS only for `WEB_ORIGIN` with FastAPI `CORSMiddleware`, and SHALL never allow `*`.
4. THE CORS check SHALL be treated as a browser restriction only. It SHALL not grant any caller a right beyond reading runs.
5. THE `GET /runs` response SHALL contain only the `Run` fields defined in `SPEC.md` section 5.
6. THE `GET /runs` response SHALL contain all runs, in the order they were created, with no filter, paging or size limit.
7. THE `web` app SHALL call `workflow` directly at `NEXT_PUBLIC_WORKFLOW_URL`, with no Next.js API routes or server actions.
8. THE `web` app SHALL call only `GET /runs` on `workflow`, and SHALL never hold a service token. No service token SHALL appear in any `NEXT_PUBLIC_` variable.
9. THE `web` app SHALL validate every `GET /runs` response with zod at the point of entry, and SHALL discard a response that fails.
10. THE `workflow` tests SHALL cover a request from `WEB_ORIGIN` and from another origin.

### Requirement 11: Run status in web

**User story:** As a user, I want to see the run status on each request, so that I know whether automation has handled it.

Source: task 3.9; sections 4 (Rules between components in web), 6, 11; Part 2 requirement 9.2; user decisions (no run data, polling limits).

#### Acceptance criteria

1. THE `web` app SHALL show the status of each request's run on that request.
2. THE run status SHALL be server state owned by TanStack Query, and SHALL not be copied into Zustand or `useState`.
3. UI components SHALL get run status only through hooks or a client interface, and SHALL never call `fetch` themselves.
4. WHILE any run is `pending` or `running`, THE `web` app SHALL refetch `GET /runs` every 2 seconds. This rule SHALL have a test.
5. THE run status SHALL be shown as text, and SHALL not rely on colour alone.
6. IF `workflow` is unreachable or its response fails validation, THEN THE `web` app SHALL keep working for reading and writing through `history`.
7. THE component tests for run status SHALL query by role or label where possible.
8. WHEN a request has no run, THE `web` app SHALL show no run status for it.
9. IF `GET /runs` fails or its response fails validation, THEN THE `web` app SHALL show one generic message, "Run status unavailable", and no run status on any request.
10. WHILE a request in the list has no run, THE `web` app SHALL refetch `GET /runs` every 2 seconds, for at most 30 seconds from when `web` first shows that request without a run. After that, it SHALL stop polling for that request and SHALL keep showing no run status for it.
11. IF `GET /runs` fails, THEN THE `web` app SHALL retry it with the same randomised exponential backoff as the Part 2 WebSocket reconnect, with a delay that never exceeds 30 seconds, and SHALL keep showing the message in criterion 9 until a fetch succeeds.
12. WHEN every run is finished and no request is within the 30 seconds in criterion 10, THE `web` app SHALL stop polling `GET /runs`. A new request without a run SHALL start polling again.
13. THE polling and retry rules in criteria 10-12 SHALL be tested with a fake clock and an injected random source, with no fixed sleeps.

### Requirement 12: Mock workflow in demo mode

**User story:** As a visitor to the demo, I want automation simulated in my browser, so that the demo shows the same behavior as the full system.

Source: task 3.10; sections 3 (Microservice rules), 4 (What this does not cover), 9 (Liskov substitution), 14 (Honesty); user decisions (demo mock, demo runs for every request, run status across tabs).

#### Acceptance criteria

1. WHILE in demo mode, THE `web` app SHALL mock `workflow` in the browser, and SHALL make no network call to `workflow`.
2. WHEN a request is created in demo mode, THE mock SHALL create a run for it with status `pending`, whatever its priority.
3. THE mock run SHALL move from `pending` to `running`, then to `succeeded` after a short fixed delay. The delay SHALL be the same for every priority. `design.md` sets it.
4. WHEN the mock run for a high priority, unassigned request succeeds, THE demo SHALL set the request's `assignee` to `on-call` with `actor` `workflow`, recorded as an event like any other demo change.
5. WHEN the mock run for any other request succeeds, THE demo SHALL make no change to the request.
6. THE mock SHALL never simulate a failed run.
7. THE mock SHALL keep runs in memory only, and SHALL not save them to `localStorage`.
8. THE mock delay SHALL be tested with an injected fake clock, with no fixed sleeps.
9. THE mock SHALL sit behind the same hooks or client interface as the HTTP version, and UI components SHALL not know which one is in use.
10. IF the mock and the HTTP version implement one interface, THEN both SHALL pass the same contract tests.
11. Other demo tabs SHALL not show the run status of a run created in another tab. They SHALL still show the `on-call` assignment through the Part 2 tab sync.
12. THE README SHALL say that demo runs are kept in memory only, and SHALL list under known limitations that other demo tabs do not show run status.
13. Demo mode SHALL provide no security guarantees, as `SPEC.md` section 4 states.

### Requirement 13: Service token values

**User story:** As the owner of each service, I want weak or example tokens refused at startup, so that a copied `.env.example` can never run with a guessable token.

Source: section 4 (rules 2, 6 and 7); user decisions (the rule Part 2 applies to `HISTORY_TO_REALTIME_TOKEN`, applied to all three tokens; distinct tokens).

#### Acceptance criteria

1. THE rule in this requirement SHALL apply to `HISTORY_TO_REALTIME_TOKEN`, `HISTORY_TO_WORKFLOW_TOKEN` and `WORKFLOW_TO_HISTORY_TOKEN`, in every service that loads them: `history` (all three), `realtime` (`HISTORY_TO_REALTIME_TOKEN`) and `workflow` (`HISTORY_TO_WORKFLOW_TOKEN` and `WORKFLOW_TO_HISTORY_TOKEN`).
2. IF a token's value is the token placeholder `replace-with-a-long-random-value`, THEN THE service SHALL refuse to start.
3. IF a token's value is shorter than 32 characters, THEN THE service SHALL refuse to start.
4. WHEN a token's value is 32 characters or more and is not the placeholder, THE service SHALL accept it.
5. THE startup error SHALL name the variable and SHALL never include its value.
6. Each `.env.example` SHALL use the token placeholder for every token it lists.
7. Each service's tests SHALL cover the placeholder, a value under 32 characters and a value of exactly 32 characters, for each token it loads.
8. THE existing Part 2 behavior for `HISTORY_TO_REALTIME_TOKEN` in `history` and `realtime` SHALL not change.
9. IF two tokens loaded by `history` or by `workflow` have the same value, THEN that service SHALL refuse to start. The error SHALL name both variables and SHALL never include the value.

### Requirement 14: Service boundaries and configuration

**User story:** As a developer, I want `workflow` kept separate from the other packages, so that each can change and fail on its own.

Source: sections 3 (Microservice rules), 5 (Configuration), 10.

#### Acceptance criteria

1. THE `workflow` service SHALL not import code from `history`, `realtime` or `web`, and none of them SHALL import from `workflow`. Each keeps its own copy of the types it needs.
2. THE `workflow` service SHALL not read the `history` event log or any other service's files, and no other component SHALL read the `workflow` database.
3. THE `history` service SHALL remain the only component that changes request state, except in demo mode.
4. IF `workflow` is down, THEN writes to `history` SHALL still succeed.
5. THE `history` `.env.example` SHALL add `WORKFLOW_URL`, `HISTORY_TO_WORKFLOW_TOKEN` and `WORKFLOW_TO_HISTORY_TOKEN`, with placeholders only.
6. THE `web` `.env.example` SHALL add `NEXT_PUBLIC_WORKFLOW_URL`, with a placeholder only.
7. THE README SHALL explain how to copy the `workflow` `.env.example` to `.env`, which variables each service now needs, and that each token must have the same value in the two services that share it.

### Requirement 15: Testing, coverage and code standards

**User story:** As a developer, I want Part 3 behavior proven by tests, so that automation and the new trust boundaries can be relied on.

Source: sections 7, 8, 9, 12, 14; user decisions (Python test names, CI).

#### Acceptance criteria

1. THE `workflow` tests SHALL live in `services/workflow/tests/`, `history` tests in `services/history/tests/`, and `web` component tests next to the component.
2. THE tests SHALL use no fixed sleeps, and SHALL wait for a condition or use a fake clock.
3. THE test names SHALL start with the ID of the test spec they implement in `design.md`. In Python, the ID SHALL follow the `test_` prefix with `-` and `.` replaced by `_`, for example `test_T_3_1_...`.
4. THE `history` and `web` code SHALL compile with TypeScript `strict: true` and contain no use of `any`.
5. WHEN Part 3 is complete, all tests SHALL pass with none skipped.
6. WHEN Part 3 is complete, `workflow` coverage SHALL be reported against the 80% target, including bad tokens, duplicates, retries and restarts. Coverage is a target and not a gate.
7. WHEN Part 3 is complete, `npm audit` SHALL be run for each Node package and pip-audit for `workflow`, and the results reported, without auto-upgrading packages.
8. THE existing CI `test` job SHALL also set up Python, install the `workflow` packages from `requirements-dev.txt`, and run the `workflow` tests with pytest.

### Requirement 16: Part 3 completion

**User story:** As the project owner, I want clear done criteria, so that I know when automation is finished.

Source: section 2 (Part 3 is done when), sections 13, 14 (Honesty).

#### Acceptance criteria

1. THE B9, B10 and B11 pull requests SHALL each get a senior review as described in `SPEC.md` section 13.
2. Part 3 SHALL be done WHEN a new high priority request is assigned to `on-call` with no user action.
3. WHEN task 3.10 is done, THE README SHALL describe Part 3 as built, and SHALL describe only what exists and works.
