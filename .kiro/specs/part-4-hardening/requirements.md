# Requirements: Part 4 Hardening

## Introduction

Part 4 proves that the four processes work together. It covers batches B12-B13 and tasks 4.1-4.13 of `SPEC.md`: one command to run everything, integration tests, a service status bar, Playwright end-to-end tests with accessibility checks, and the final README.

Part 4 also takes in the items from the "Part 4 hardening" list in `PROGRESS.md` that an existing `SPEC.md` rule already requires. The section "Part 4 hardening items from PROGRESS.md" at the end lists every item, whether it is included, and why.

The Playwright tests run in GitHub Actions, because the sandbox cannot install a browser. They also cover the open user checks that need the real services: F-2.13 (Part 2) and F-3.13 (Part 3).

Branch and merge (Part 5), user login, deploying the services, TLS and mTLS, and Docker are not covered here.

`SPEC.md` is the master spec. If this document and `SPEC.md` disagree, `SPEC.md` wins and the conflict must be raised before building.

Each requirement lists its source: the `SPEC.md` tasks and sections it comes from. "User decision" marks a point the user decided for this part. "PROGRESS.md" marks an item from the Part 4 hardening list.

## Glossary

- **history:** the Node, TypeScript and Express service on port 3001. Source of truth for requests and their events.
- **realtime:** the Node, TypeScript and ws service on port 3002.
- **workflow:** the Python and FastAPI service on port 8000.
- **web:** the Next.js (App Router) app on port 3000.
- **The four processes:** `history`, `realtime`, `workflow` and `web`.
- **Internal endpoint:** an endpoint that only another service may call: `realtime` `POST /publish`, `workflow` `POST /events`, and `history` `PATCH /requests/:id` with the workflow token (`SPEC.md` section 4).
- **Service token:** a secret sent as `Authorization: Bearer <token>` on an internal call. There are three: `HISTORY_TO_REALTIME_TOKEN`, `HISTORY_TO_WORKFLOW_TOKEN` and `WORKFLOW_TO_HISTORY_TOKEN`.
- **Another service's token:** a valid service token for a different link than the endpoint accepts.
- **Integration test:** a Vitest test in `tests/integration/` that runs services as separate processes and talks to them over their APIs.
- **End-to-end test:** a Playwright test in `tests/e2e/` that drives `web` in a real browser, with all four processes running and no mocked APIs.
- **Browser context:** a Playwright browser context, which behaves like a separate browser window with its own storage.
- **Status bar:** the part of `web` that shows whether each service is up or down (task 4.6).
- **User check:** an item in a `tasks.md` completion list that only the user ticks.
- **Demo mode:** `web` built with `NEXT_PUBLIC_DEMO=true`.
- **ApiError:** the error body `{ error: { code, message } }` used by every non-2xx response.

## Requirements

### Requirement 1: One command for local development

**User story:** As a developer, I want one command that starts the whole system, so that I can run and demo it without opening four terminals.

Source: task 4.1; sections 3, 5 (Configuration), 10, 15 (concurrently), 17.

#### Acceptance criteria

1. WHEN `npm run dev` is run in the repo root, THE repo SHALL start `history`, `realtime`, `workflow` and `web`, each as its own process, using concurrently.
2. Each process SHALL use the port in `SPEC.md` section 3: `web` 3000, `history` 3001, `realtime` 3002 and `workflow` 8000.
3. Each process SHALL read its configuration from its own package's `.env`. THE repo root SHALL have no `.env` or `.env.example`.
4. THE command SHALL start `web` with demo mode off, so that it calls the real services.
5. Task 4.1 has no test. It SHALL be verified by running `npm run dev` and checking that all four processes answer.

### Requirement 2: Integration test setup

**User story:** As a developer, I want the services tested together over their real APIs, so that a broken link between them is caught before a pull request is merged.

Source: tasks 4.2-4.5; sections 3 (Microservice rules), 4 (rule 7), 8, 14 (Honesty).

#### Acceptance criteria

1. THE integration tests SHALL live in `tests/integration/` and SHALL use Vitest.
2. THE integration tests SHALL start each service they need as a separate process, and SHALL talk to it only over HTTP and WebSocket. They SHALL not import code from any service or from `web`.
3. EACH test run SHALL generate its own service tokens. No token SHALL be committed, printed or written to a log.
4. EACH test run SHALL use new temporary data files for `history` and `workflow`, and SHALL never use the default data files.
5. THE integration tests SHALL stop every process they start, including when a test fails.
6. THE integration tests SHALL use no fixed sleeps, and SHALL wait for a condition with a time limit.
7. THE test names SHALL start with the ID of the test spec they implement in `design.md`.

### Requirement 3: An event reaches the WebSocket

**User story:** As a user, I want a change saved in `history` pushed to open browsers, so that other windows update without a refresh.

Source: task 4.2; sections 3, 5 (realtime).

#### Acceptance criteria

1. WHEN a request is created with `POST /requests` on `history`, THE WebSocket client connected to `realtime` `/ws` with the `WEB_ORIGIN` origin SHALL receive the `request.created` event.
2. THE received event SHALL equal the event in the 201 response from `history`.

### Requirement 4: A high priority request is assigned across services

**User story:** As a user, I want the automatic assignment proven across real services, so that I can rely on it outside of unit tests.

Source: task 4.3; sections 4 (rules 3 and 4), 5 (workflow).

#### Acceptance criteria

1. WHEN a `high` priority request is created on `history` with `history`, `realtime` and `workflow` running, THE request SHALL become assigned to `on-call`, with no other call from the test.
2. THE request's events SHALL include a `request.updated` event with `actor` `workflow` and `changes` equal to `{ assignee: "on-call" }`.
3. THE `workflow` `GET /runs` response SHALL show a `succeeded` run for the `request.created` event.

### Requirement 5: Catch up after workflow restarts

**User story:** As a user, I want a request saved while `workflow` is down processed when it returns, so that an outage loses no automation.

Source: task 4.4; sections 3 (Microservice rules), 5 (history, Outbox), 17 (steps 8 and 9).

#### Acceptance criteria

1. WHILE `workflow` is stopped, THE `POST /requests` call for a `high` priority request SHALL succeed with 201.
2. WHEN `workflow` is started again, THE request SHALL become assigned to `on-call` with no other call from the test.

### Requirement 6: Internal endpoints reject bad tokens

**User story:** As the owner of each service, I want every internal endpoint proven to reject callers without the right token, so that zero trust holds across the running system.

Source: task 4.5; sections 4 (Who may call what, rules 1 and 2), 5 (error table, history Part 1 scope); task 3.5.

#### Acceptance criteria

1. THE integration tests SHALL cover each internal endpoint with no token, a wrong token, and each of the two other services' tokens.
2. FOR `realtime` `POST /publish` and `workflow` `POST /events`, each of these calls SHALL get 401 `unauthorized`.
3. FOR `history` `PATCH /requests/:id`, a wrong token and each other service's token SHALL get 401 `unauthorized`.
4. FOR `history` `PATCH /requests/:id` with no token, THE call SHALL be handled as a browser edit, as task 3.5 requires. A workflow-shaped body, `{ changes: { assignee: "on-call" } }`, SHALL get 400 `invalid_request`. See open point 4.
5. A rejected call SHALL change nothing: `history` appends no event, `realtime` sends nothing to WebSocket clients, and `workflow` creates no run.

### Requirement 7: Service status bar

**User story:** As a user, I want to see which services are up, so that I understand why live updates or run status are missing.

Source: task 4.6; sections 3, 4 (Rules between components in web), 5 (`GET /health`), 6, 11, 17 (step 1).

#### Acceptance criteria

1. THE `web` app SHALL show a status bar with `history`, `realtime` and `workflow`, each shown as up or down.
2. A service SHALL be shown as up only WHEN its `GET /health` returns 200 with a body that passes zod validation as `{ status: "ok" }`. Any other result, including a network error, SHALL show it as down.
3. THE status SHALL be shown as text, and SHALL not rely on colour alone.
4. THE health status SHALL be server state owned by TanStack Query, and SHALL not be copied into Zustand or `useState`.
5. UI components SHALL get the health status only through hooks or a client interface, and SHALL never call `fetch` themselves.
6. THE `web` app SHALL take each service address from its `NEXT_PUBLIC_` config, and never from a request or a URL parameter.
7. IF any service is down, THEN THE rest of the app SHALL keep working as before. The status bar SHALL never block reading or writing through `history`.
8. THE component tests for the status bar SHALL query by role or label where possible.

### Requirement 8: End-to-end test setup and CI

**User story:** As a developer, I want the main user flows tested in a real browser on every pull request, so that a change that breaks a flow cannot reach `main`.

Source: task 4.7; sections 4 (rule 7), 8, 14 (Honesty), 15; user decision (run in GitHub Actions).

#### Acceptance criteria

1. THE end-to-end tests SHALL live in `tests/e2e/` and SHALL use `@playwright/test`.
2. THE end-to-end setup SHALL start the four processes with service tokens generated for the run and new temporary data files, so that each run starts with clean data.
3. THE end-to-end tests SHALL use no mocked APIs. `web` SHALL call the real `history`, `realtime` and `workflow`.
4. THE end-to-end tests SHALL run in GitHub Actions on every pull request to `main`. The job SHALL install the browser it needs.
5. THE CI job SHALL fail IF any end-to-end test fails or is skipped.
6. No service token SHALL appear in the repo, the CI logs or any uploaded CI artifact.
7. THE end-to-end tests SHALL use no fixed sleeps, and SHALL wait for a condition, such as a visible element, with a time limit.
8. THE test names SHALL start with the ID of the test spec they implement in `design.md`.
9. Because the sandbox cannot install a browser, THE agent SHALL not report an end-to-end test as passing unless a GitHub Actions run shows it passing. The pull request SHALL link that run.

### Requirement 9: Create, edit, view history and undo in a browser

**User story:** As a user, I want the core flow proven in a real browser, so that the tracker works end to end and not only in component tests.

Source: task 4.8; sections 5 (history), 6.

#### Acceptance criteria

1. THE end-to-end test SHALL create a request through the create form, and the request SHALL appear in the list.
2. THE test SHALL edit the request, and the list SHALL show the new value.
3. THE test SHALL open the history panel, which SHALL show the creation and the edit with who made each change.
4. THE test SHALL click Undo, and the request SHALL show the value it had before the edit.

### Requirement 10: Live updates between browser contexts

**User story:** As a user, I want changes made in one window to appear in another, so that two people see the same data without refreshing.

Source: task 4.9; section 2 (Part 2 is done when); Part 2 user check F-2.13; user decision (cover F-2.13).

#### Acceptance criteria

1. THE end-to-end test SHALL open `web` in two browser contexts, A and B.
2. WHEN a request is created in A, THE request SHALL appear in B without a reload.
3. WHEN the request is edited in A, THE new value SHALL appear in B without a reload.
4. WHEN the edit is undone in A, THE previous value SHALL appear in B without a reload.
5. Criteria 2-4 SHALL match the scenario of F-2.13. A passing run is evidence for the user check. Only the user ticks F-2.13 (Requirement 17).

### Requirement 11: High priority request in a browser

**User story:** As a user, I want to see a new high priority request assign itself, so that I know automation works with the real services.

Source: task 4.10; section 2 (Part 3 is done when); Part 3 user check F-3.13; user decision (cover F-3.13).

#### Acceptance criteria

1. WHEN a `high` priority request is created through the create form with the four processes running, THE request SHALL show `on-call` as its assignee without a reload or any other user action.
2. Criterion 1 SHALL match the scenario of F-3.13. A passing run is evidence for the user check. Only the user ticks F-3.13 (Requirement 17).

### Requirement 12: The app works with workflow stopped

**User story:** As a user, I want the tracker to keep working when `workflow` is down, and to catch up when it returns, so that one failed service does not stop my work.

Source: task 4.11; sections 3 (Microservice rules), 5 (Outbox), 17 (steps 8 and 9).

#### Acceptance criteria

1. THE end-to-end setup SHALL let a test stop `workflow` and start it again with the same data file.
2. WHILE `workflow` is stopped, creating, editing and undoing a request in `web` SHALL each work as when it is running.
3. WHILE `workflow` is stopped, a `high` priority request created in `web` SHALL be saved and shown unassigned.
4. WHEN `workflow` is started again, THAT request SHALL show `on-call` as its assignee without a reload.

### Requirement 13: Automated accessibility checks

**User story:** As a user who relies on assistive technology, I want the main screens checked automatically, so that common accessibility faults are caught.

Source: task 4.12; sections 11, 15 (`@axe-core/playwright`).

#### Acceptance criteria

1. THE end-to-end tests SHALL run `@axe-core/playwright` on each main screen of `web`. `design.md` lists the screens. See open point 6.
2. THE test SHALL fail IF axe reports a violation. See open point 6.
3. THE checks SHALL run against the WCAG 2.2 AA target in `SPEC.md` section 11.
4. Passing these checks SHALL not be described as WCAG compliance in the README or anywhere else.

### Requirement 14: Final README

**User story:** As a new developer, I want one README that explains the system, so that I can run it, test it and understand its limits.

Source: task 4.13; sections 3, 4 (What this does not cover), 11, 14 (Honesty), 16.

#### Acceptance criteria

1. THE README SHALL include an architecture diagram of the four processes and the calls between them.
2. THE README SHALL describe the zero trust model: who may call what, one token per direction, least privilege for `workflow`, validation on receipt and fail closed.
3. THE README SHALL list the limitations, including: there is no user login, so anyone who can reach `history` can act as Alice or Bob; there is no TLS or mTLS; both are required before any real deployment; and demo mode provides no security guarantees.
4. THE README SHALL explain how to run the system with `npm run dev`, and how to run the unit, integration and end-to-end tests, including that the end-to-end tests run in GitHub Actions.
5. THE README SHALL keep the demo link and the demo limitations from Parts 1-3.
6. THE README SHALL not claim WCAG compliance.
7. THE README SHALL describe only what exists and works when task 4.13 is done. Part 5 SHALL be listed as planned and optional.
8. Task 4.13 has no test. It SHALL be verified by checking each statement against behavior that exists.

### Requirement 15: Services fail visibly at startup

**User story:** As a developer, I want a service that cannot open its port to stop with an error, so that `npm run dev` and the end-to-end setup never report a service as started when it is not.

Source: tasks 4.1, 4.7; sections 4 (rule 6), 7; PROGRESS.md (`server.ts` logs "listening" when the port is taken).

#### Acceptance criteria

1. IF a service cannot listen on its port, including when the port is taken, THEN THE service SHALL log the error and exit with status 1.
2. IN that case, THE service SHALL not log that it is listening.
3. THE log SHALL contain no token or other secret.

### Requirement 16: Event log integrity

**User story:** As the owner of `history`, I want a failed write never to block the next startup, and a log that breaks the contract never to load, so that the source of truth stays correct.

Source: sections 5 (Data, history, Persistence), 9 (Fail fast); PROGRESS.md (failed append and load checks).

#### Acceptance criteria

1. IF an append to the event log fails, THEN THE `history` service SHALL truncate the file to its length before that append, and the write SHALL fail with 500 `internal_error`.
2. IN that case, THE event SHALL not be published to `realtime` or recorded for delivery to `workflow`.
3. WHEN `history` opens the event log, it SHALL stop startup with an error that names the line number IF any of the following is true:
   1. The `seq` values are not 1, 2, 3 and so on, with no gap or repeat.
   2. A `request.created` event does not have all four fields (`title`, `priority`, `status` and `assignee`) in `changes`.
   3. `undoes` is present on an event that is not `request.undone`.
   4. A `title` is not 1-200 characters after trimming, or is not stored trimmed.
   5. An `assignee` is not `null` and is not 1-50 characters after trimming, or is not stored trimmed.
4. THE existing rules for a truncated last line and a complete last line with no newline SHALL not change.
5. THE startup error SHALL not include the content of the line.

### Requirement 17: Publishing to realtime follows no redirect

**User story:** As the owner of `history`, I want the realtime token sent only to `realtime`, so that a redirect can never pass it to another address.

Source: sections 4 (rules 2 and 7), 7 (Service URLs come from config); Part 3 R8.9 and R9.16 (the same rule on the other two links); PROGRESS.md (`HttpEventPublisher`).

#### Acceptance criteria

1. THE `history` publish call to `realtime` SHALL not follow redirects.
2. IF `realtime` answers with a 3xx, THEN THE publish SHALL count as failed, and SHALL be logged without the token.
3. THE `history` write SHALL still succeed with the same status and body, as for any other failed publish.

### Requirement 18: Health check open to any caller

**User story:** As the owner of `history`, I want `GET /health` to answer every caller the same way, so that the health check behaves as the contract says.

Source: section 4 (Who may call what: `GET /health`, Anyone); task 3.5; PROGRESS.md (review nit on the `/health` exemption).

#### Acceptance criteria

1. WHEN a request reaches the `history` health handler with the workflow token, THE `history` service SHALL return 200 `{ status: "ok" }`, whatever the case of the path or a trailing slash.
2. THE workflow token SHALL still get 403 `forbidden` on every other endpoint except `PATCH /requests/:id`.

### Requirement 19: Build check on pull requests

**User story:** As a developer, I want the static build checked on every pull request, so that `main` is always demoable.

Source: section 1 (`main` is always working and demoable), task 1.18 (static export); PROGRESS.md (`next build` in CI).

#### Acceptance criteria

1. THE CI workflow SHALL run `next build` for `web` on every pull request to `main`.
2. THE CI job SHALL fail IF the build fails.

### Requirement 20: Testing, coverage, audits and code standards

**User story:** As a developer, I want Part 4 measured the same way as earlier parts, so that the whole system can be relied on.

Source: sections 7, 8, 9, 12, 14, 15.

#### Acceptance criteria

1. WHEN Part 4 is complete, all unit, component, integration and end-to-end tests SHALL pass, with none skipped.
2. WHEN Part 4 is complete, coverage SHALL be reported for every area in `SPEC.md` section 8. Coverage is a target and not a gate. IF an area is below target, THEN the important untested behavior SHALL be listed and the user asked before more tests are written.
3. WHEN Part 4 is complete, all flows in tasks 4.8-4.11 SHALL pass in GitHub Actions.
4. WHEN Part 4 is complete, `npm audit` SHALL be run in each Node package and pip-audit in `workflow`, and the results reported, without auto-upgrading packages.
5. New TypeScript code SHALL compile with `strict: true` and SHALL contain no use of `any`.
6. THE only new packages SHALL be concurrently, `@playwright/test` and `@axe-core/playwright` from `SPEC.md` section 15, and the standard companions allowed by section 14. Any other package SHALL need the user's approval first.
7. Lockfiles SHALL be committed.

### Requirement 21: Part 4 completion

**User story:** As the project owner, I want clear done criteria, so that I know when hardening is finished.

Source: section 2 (Part 4 is done when), sections 13, 14 (Honesty); user decision (cover F-2.13 and F-3.13).

#### Acceptance criteria

1. THE B12 and B13 pull requests SHALL each get a senior review, as described in `SPEC.md` section 13.
2. WHEN B13 is merged, THE code SHALL get one junior review, as described in `SPEC.md` section 13.
3. Part 4 SHALL be done WHEN all tests pass, coverage is reported against section 8, and the junior review is complete.
4. THE agent SHALL never tick a user check. FOR F-2.13 and F-3.13, the agent SHALL give the user the passing GitHub Actions run of Requirements 10 and 11 as evidence, and the user SHALL decide whether to tick them.

## Part 4 hardening items from PROGRESS.md

An item is included when an existing `SPEC.md` rule already requires the behavior, or a Part 4 task needs it. An item is left out when it adds behavior `SPEC.md` does not define, or needs a `SPEC.md` change first (section 1, Spec changes).

| Item | Included | Reason |
|---|---|---|
| A rejected save restarts the edit form, losing the draft and focus | No | `SPEC.md` requires the request to roll back and an error to show (section 6), but says nothing about keeping the draft or focus. See open point 9. |
| 401 for an `Authorization` header on `POST /requests` and `POST /requests/:id/undo` | No | `SPEC.md` disagrees with itself: the error table says 401 for "an `Authorization` header where none is accepted", but the check order puts the 401 on `PATCH` only. This needs a `SPEC.md` change first. See open point 1. |
| `server.ts` logs "listening" when the port is taken | Yes, Requirement 15 | Tasks 4.1 and 4.7 start all services. A service that reports success without listening makes both unreliable. |
| A failed append leaves a partial line, and load checks for `seq`, fields, `undoes` and lengths | Yes, Requirement 16 | Section 5 defines these rules for every event and requires that state survive a restart. |
| `next build` in CI on pull requests | Yes, Requirement 19 | Section 1 requires `main` to be always demoable, and the demo is a static build. |
| Refetch events on a 409 `nothing_to_undo` | No | No `SPEC.md` rule requires it. Section 4 treats the disabled Undo button as a convenience, and the 409 is already shown as an error. |
| `HttpEventPublisher` sets `redirect: 'error'` | Yes, Requirement 17 | Section 4 rule 2 sends each token only to its own receiver. Part 3 applied the same rule to the other two links. |
| `HttpEventPublisher` and `HttpWorkflowDelivery` call `response.body?.cancel()` | No | No `SPEC.md` rule covers it, and it has no behavior a user or caller can see. See open point 10. |
| Require `undoes` on `request.undone` in all three schemas | No | The contract types `undoes` as optional (`undoes?: string`). Making it required changes the contract, which section 5 forbids without approval. See open point 2. |
| Ping and pong heartbeat in `realtime` | No | `SPEC.md` does not define it. It is new behavior. |
| Park a request that `workflow` rejects with a 4xx, and log every failure | No | Section 5 says the outbox retries until `workflow` answers 202. Parking contradicts that and needs a `SPEC.md` change. See open point 3. |
| `history` and `realtime` check that `WEB_ORIGIN` is an origin | No | Section 5 only requires `WEB_ORIGIN` to be set. Both services compare the `Origin` header to it exactly, so a malformed value already fails closed. |
| Test that `HttpRunsClient` calls `fetch` with no options | No | A review nit. It adds a test for behavior that already works, and section 8 says not to add tests only to raise the numbers. |
| The `/health` exemption matches only `/health` | Yes, Requirement 18 | Section 4 says `GET /health` is open to anyone. Today the workflow token gets 403 on `/HEALTH` and `/health/`, which reach the same handler. |
| Token length counts UTF-16 units in `history` and code points in `workflow` | No | The 32-character rule comes from Part 3, not `SPEC.md`, and the two counts differ only for characters outside the Basic Multilingual Plane. Changing it is a Part 3 decision. |
| Starlette `TestClient` warns that `httpx` is deprecated in favour of `httpx2` | No | `PROGRESS.md` says to revisit it only if `httpx2` is added to `SPEC.md`. Section 15 lists `httpx`. |

## Open points

`SPEC.md` leaves these points open. Each needs a decision before `design.md` is written, unless it says otherwise.

1. **401 on other `history` writes.** The error table and the check order disagree about an `Authorization` header on `POST /requests` and `POST /requests/:id/undo`. Part 3 (R7.10) deferred this to Part 4. Should `SPEC.md` be changed, and if so, which way?
2. **`undoes` on `request.undone`.** Should the contract make `undoes` required on `request.undone`? That is a contract change in section 5.
3. **Outbox and permanent 4xx.** Section 5 says the outbox retries until it gets 202, so one request that `workflow` always rejects blocks every later one. Should `SPEC.md` add a limit?
4. **No token on `history` `PATCH` (task 4.5).** Task 4.5 says every internal endpoint "rejects" no token, but task 3.5 says a `PATCH` with no `Authorization` header is a browser edit. Requirement 6 criterion 4 reads "rejects" as a 400 for a workflow-shaped body. Is that right?
5. **The second Part 3 user check.** You asked to cover two Part 3 user checks that need the real services. Part 3 has two user checks, but only F-3.13 needs the real services. F-3.14 uses the live demo, and you have already ticked it. If you meant the task 3.9 checks F-3.8 ("Run status unavailable" while `workflow` is stopped) and F-3.15 (run status comes back), they would fit task 4.11. Should they be added there?
6. **Accessibility checks.** `web` is a single page. Which states count as "main screens" (for example the list, the create form with errors, a selected request with its history panel)? Should the test fail on every axe violation, or only on serious and critical ones?
7. **Status bar details.** `SPEC.md` does not say:
   1. How often `web` checks each service.
   2. How `web` checks `realtime`. `realtime` sends no CORS headers (section 7 lists CORS as "n/a" for it), so a browser cannot read its `/health` response. `NEXT_PUBLIC_REALTIME_URL` is also a `ws://` address. The options are adding CORS to `realtime` `GET /health`, or showing `realtime` as up while the WebSocket is connected.
   3. What the status bar shows in demo mode, where no service runs.
8. **End-to-end details.** `SPEC.md` does not say:
   1. Which browsers run. Chromium only would keep the CI job short.
   2. Whether `web` runs as `next dev` or as the static build in the end-to-end tests.
   3. Whether the integration tests also run in GitHub Actions, or only locally before each pull request.
   4. How `npm run dev` behaves when one process exits: stop the others, or keep them running.
   5. Whether `npm run dev` expects `services/workflow/.venv` to exist, as the README describes, or creates it.
9. **Edit form after a rejected save.** Should the draft and focus be kept? This needs a rule in section 6 or 11 before it can be built.
10. **Response bodies in the `history` HTTP clients.** Should `HttpEventPublisher` and `HttpWorkflowDelivery` cancel unused response bodies? This would be a code standard rather than a behavior, and needs your approval.
11. **Event log truncation failure.** If the truncation in Requirement 16 criterion 1 also fails, should `history` stop accepting writes, or exit? The delivered-events file in Part 3 can have the same partial-line problem. Should Requirement 16 cover it too?
