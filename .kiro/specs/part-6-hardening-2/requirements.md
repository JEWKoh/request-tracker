# Requirements: Part 6 Hardening, round 2

## Introduction

Part 6 closes the open hardening items that `PROGRESS.md` lists for Parts 4 and 5. It adds no feature and no event type. It covers batches B16 to B20 and tasks 6.1-6.27 of `SPEC.md`: the spec (B16), server hardening in `history` and `realtime` (B17), a check of `workflow` (B18), `web` fixes (B19), and end-to-end and CI fixes (B20).

These requirements describe behavior. `design.md` defines the rules, the decisions and the test IDs. The owner's request for Part 6 is the approval of these three documents and of the `SPEC.md` changes listed under "Mismatches" at the end of `tasks.md`.

`SPEC.md` is the master spec. If this document and `SPEC.md` disagree, `SPEC.md` wins and the conflict must be raised before building.

Each requirement lists its source: the `PROGRESS.md` item or `SPEC.md` section it comes from, and the owner decisions on Part 6.

Not covered: a new endpoint, a new event type, a new package, a new service, a change to a rate limit, and everything in Parts 1 to 5 that is not named below.

## Glossary

- **history:** the Node, TypeScript and Express service on port 3001. Source of truth for requests and their events.
- **realtime:** the Node, TypeScript and `ws` service on port 3002.
- **workflow:** the Python and FastAPI service on port 8000.
- **web:** the Next.js (App Router) app on port 3000.
- **Outbox:** the part of `history` that delivers each `request.created` event to `workflow` until `workflow` answers 202.
- **Rejection:** a delivery attempt that `workflow` answers with a 4xx status.
- **Parked event:** an event that the outbox has stopped retrying after 5 rejections in a row. It stays in the event log.
- **Heartbeat:** the ping that `realtime` sends to every connected client, and the pong that the client answers with.
- **Origin:** scheme, host and an optional port, for example `http://localhost:3000`. No path, no trailing slash, no wildcard.
- **Code point:** one Unicode scalar value. A character outside the basic plane is one code point and two UTF-16 units.
- **Fake clock:** a test double for timers and time, so a test never waits for real time.
- **Pending button:** a button that is disabled while the call it started has not answered.

## Requirements

### Requirement 1: The outbox parks a request that `workflow` rejects

**User story:** As an operator, I want a request that `workflow` refuses for good to stop blocking the ones behind it, so that one bad event does not stop all automation.

Source: `PROGRESS.md` (outbox item); owner decision 2; `SPEC.md` section 5 (Outbox).

#### Acceptance criteria

1. THE outbox SHALL keep delivering one event at a time, in `seq` order.
2. WHEN `workflow` answers an attempt with a 4xx status, THE outbox SHALL count a rejection. AFTER 5 rejections in a row for the same event, THE outbox SHALL park that event.
3. A network error, a timeout, a 5xx status, and any other answer that is not 202 and not 4xx SHALL never count as a rejection and SHALL set the count of rejections in a row back to zero. THE outbox SHALL keep retrying such an event every 5 seconds, with no limit.
4. A parked event SHALL stay in the event log and SHALL not be added to the delivered log. THE outbox SHALL skip it, so the events behind it are delivered.
5. THE outbox SHALL log every failed attempt with the event's `seq` and the reason (the status code, or the kind of network error). THE outbox SHALL log the parking with the `seq`. No log line SHALL contain a token or any part of a request or response body.
6. THE outbox SHALL not retry a parked event until `history` restarts. The parked state SHALL not be stored: after a restart the event is pending again and gets 5 more attempts.
7. A parked event SHALL not stop `history` from accepting and persisting writes.
8. THE retry interval, the limit of 5 and the timers SHALL be injected, so that tests use a fake clock and never wait.

### Requirement 2: `realtime` closes dead connections

**User story:** As an operator, I want `realtime` to drop a browser that has silently gone away, so that it does not keep dead connections.

Source: `PROGRESS.md` (heartbeat item); owner decisions 3 and 4.

#### Acceptance criteria

1. EVERY 30 seconds, THE `realtime` service SHALL send a ping to every connected client.
2. A client that has not answered with a pong since the previous ping SHALL be terminated at the next ping time and removed from the set of clients.
3. A client that answers SHALL stay connected and SHALL keep receiving events.
4. A client that connects between two pings SHALL be treated as having answered, so it has a full interval to answer its first ping.
5. THE heartbeat timer SHALL start when the server listens, and SHALL be cleared when the server closes. No timer SHALL stay open after the server stops.
6. THE interval and the timer functions SHALL be injected, so that tests use a fake clock.
7. Ping and pong frames SHALL not change the existing rules for client messages: a message from a client is still dropped, and one over 1 KB still closes that connection.

### Requirement 3: `WEB_ORIGIN` must be an origin

**User story:** As an operator, I want a wrong `WEB_ORIGIN` to stop the service at start, so that I do not find out from a rejected browser.

Source: `PROGRESS.md` (origin item); `SPEC.md` section 5 (Configuration), section 4 rule 6; the rule that `workflow` already applies in `load_config.py`.

#### Acceptance criteria

1. `history` and `realtime` SHALL refuse to start unless `WEB_ORIGIN` is an http or https origin, by the same rule as `workflow`: `http` or `https`, then `://`, then a host of letters, digits, dots and hyphens or a bracketed IPv6 address, then an optional port of 1 to 5 digits, and nothing else.
2. A value with a path, a trailing slash, a query, credentials, a wildcard, another scheme or no scheme SHALL be refused.
3. THE error SHALL name the variable, read `WEB_ORIGIN must be an http or https origin, such as http://localhost:3000.`, and never include the value.
4. Accepted values SHALL work as before: CORS in `history` and the upgrade check in `realtime` still compare the value exactly.

### Requirement 4: `undoes` is required on `request.undone`

**User story:** As a maintainer, I want every service to agree that an undo event names the event it reverses, so that the three schemas cannot drift.

Source: `PROGRESS.md` (schema item); `SPEC.md` section 1 (Commits), section 5 (Data).

#### Acceptance criteria

1. THE event schema of `history` SHALL require `undoes`, a UUID, on a `request.undone` event, and SHALL keep rejecting `undoes` on every other type.
2. THE event schema of `realtime` SHALL do the same, and `POST /publish` SHALL answer 400 for a `request.undone` event with no `undoes`.
3. THE event schema of `web` SHALL do the same. It already does, and a test SHALL pin it.
4. THE change SHALL be made provider first: `history`, then `realtime`, then `web`, each in its own commit.
5. A stored `request.undone` line with no `undoes` SHALL stop `history` at start as a corrupt line, with the existing message that names the line number and not its content. IF such a line exists in stored or demo data that must keep loading, THEN this item stops (STOP case 2 of the owner's request).

### Requirement 5: The `Authorization` rule covers every write

**User story:** As a security reviewer, I want one rule for the `Authorization` header on every write, so that no write endpoint treats it differently.

Source: `PROGRESS.md` (401 item); owner decision 1; `SPEC.md` section 4 rule 1 and section 5 (check order).

#### Acceptance criteria

1. `POST /requests` and `POST /requests/:id/undo` SHALL answer 401 `unauthorized` to an `Authorization` header that is not the `workflow` token, as `PATCH` does.
2. THE check SHALL be in the same place in the check order as for `PATCH`: after the rate limit and before the body is read. A malformed, an oversized or an invalid body with such a header SHALL get 401, and an unknown request id SHALL get 401 and not 404.
3. THE `workflow` token on these two endpoints SHALL keep getting 403 `forbidden`, before the body is read, as on every endpoint it may not use.
4. A call with no `Authorization` header SHALL behave as before.
5. A header on `GET` endpoints and on `GET /health` SHALL behave as before.
6. THE check order in `SPEC.md` section 5 SHALL read: rate limit (429), `Authorization` header on `PATCH` and on every `POST` endpoint (401, or 403 for the `workflow` token), body size (413), body validation (400), lookup (404), state check (409).

### Requirement 6: Token length counts code points everywhere

**User story:** As an operator, I want one rule for the length of a token, so that a token accepted by one service is not refused by another.

Source: `PROGRESS.md` (review nits); `services/workflow` `load_config.py`.

#### Acceptance criteria

1. `history` and `realtime` SHALL count the length of each token in code points, as `workflow` does. The minimum of 32 SHALL not change, and no existing minimum SHALL be loosened.
2. A token of 32 non-ASCII code points SHALL be accepted, and a token of 31 code points SHALL be refused, even when it is longer than 32 UTF-16 units.
3. THE error messages SHALL not change.
4. `workflow` SHALL not change. A test SHALL pin its rule.

### Requirement 7: Responses from services are released

**User story:** As an operator, I want `history` to free the connection after each call to `realtime` and `workflow`, so that sockets are not held by unread bodies.

Source: `PROGRESS.md` (body item).

#### Acceptance criteria

1. `HttpEventPublisher` and `HttpWorkflowDelivery` SHALL call `response.body?.cancel()` for every response, whatever its status.
2. A response with no body, or a `cancel` that rejects, SHALL not change the result of the call and SHALL not cause an unhandled rejection.

### Requirement 8: `DraftService` uses a narrow interface, and the draft check is linear

**User story:** As a maintainer, I want `DraftService` to depend on what it uses, and the startup check to stay fast on a large log.

Source: `PROGRESS.md` (`DraftService` item); `SPEC.md` section 9 (Interface segregation, Dependency inversion).

#### Acceptance criteria

1. `DraftService` SHALL depend on an interface that holds only what it uses, declared by the provider, and not on the class `TrackerService`.
2. `TrackerService.append` and `TrackerService.runExclusive` SHALL not be public if nothing else uses them.
3. THE startup check of drafts against the event log SHALL index the events by id, so that its cost grows with the number of events plus the number of drafts, and not with their product.
4. THE behavior SHALL not change, and the existing tests SHALL pass unchanged.

### Requirement 9: One shared append-only JSONL store

**User story:** As a maintainer, I want one implementation of the append-only file, so that a fix made once is made for the event log and for drafts.

Source: `PROGRESS.md` (store item); `SPEC.md` section 5 (Persistence).

#### Acceptance criteria

1. `JsonlEventStore` and `JsonlDraftStore` SHALL use one shared append-only JSONL store. Each keeps its own record type, its own parser and its own messages.
2. THE existing tests SHALL pass unchanged. IF they cannot, THEN this item stops (STOP case 3 of the owner's request).
3. THE size of the file SHALL be read from the file system, and not computed with `Buffer.byteLength` of the decoded text.
4. A line that is not valid UTF-8 SHALL be corrupt: a complete line stops the start with its line number and no content, and a last line with no newline is treated as truncated.
5. A write that fails SHALL be cut back to the real size of the file.
6. THE byte count that is logged for a removed truncated last line SHALL be the real number of bytes removed, also when the cut splits a multi-byte character.
7. A store that cannot write, because the cut back also failed, SHALL refuse every later write with a typed error that `routes/apiError.ts` maps to 500 `internal_error`, without logging each refused write. This holds for both stores.
8. NO file in `repositories/` or `domain/` SHALL import from `routes/`. `eventLogUnavailable` SHALL move out of `routes/apiError.ts`.

### Requirement 10: A form keeps what the user typed and where the focus is

**User story:** As a keyboard user, I want a failed save to leave my text and my place alone, so that I can fix and send again.

Source: `PROGRESS.md` (form item); `SPEC.md` section 11.

#### Acceptance criteria

1. WHEN a save is rejected and rolled back, THE edit form SHALL keep the values the user typed and SHALL not be rebuilt. The focus SHALL stay on the control that had it.
2. THE edit form SHALL still follow the server's values after an undo or a live event, as in Part 4a.
3. A pending button SHALL keep keyboard focus: if it had focus when it became disabled, it SHALL have focus again when it is enabled, unless the user moved the focus elsewhere in the meantime.
4. A pending button SHALL keep its accessible name, and a second click while pending SHALL send no second call.
5. THE existing assertions that a pending button is disabled SHALL not change.

### Requirement 11: `web` refetches events after a refused undo, and uses one query key

**User story:** As a user, I want the history to catch up when an undo is refused, so that I see why.

Source: `PROGRESS.md` (refetch item and review item).

#### Acceptance criteria

1. WHEN an undo answers 409 `nothing_to_undo`, THE `web` app SHALL refetch the events of that request.
2. `useUpdateRequest` and `useLiveEvents` SHALL build their query keys with `eventsQueryKey`. NO literal `['events'` SHALL remain in the source of `web`, outside the definition of `eventsQueryKey`.

### Requirement 12: `HttpClient` has a request timeout

**User story:** As a user, I want a request to `history` that never answers to end in an error, so that the app does not wait forever.

Source: `PROGRESS.md` (timeout item); `SPEC.md` section 5 (TrackerClient, invalid responses).

#### Acceptance criteria

1. EVERY call of `HttpClient` SHALL carry an `AbortSignal.timeout` of 10 seconds, set by a named constant.
2. A call that times out SHALL fail as any other network error does: the generic message, and an optimistic edit rolls back.
3. THE timeout SHALL be injectable, so that a test does not rely on fake timers advancing it.
4. `HttpHealthClient` SHALL not change, because its tests T-4.59 and T-4.60 would have to be weakened.
5. A test SHALL show that `HttpRunsClient` calls `fetch` with the URL only and no options.

### Requirement 13: Test IDs are used once, at the right level

**User story:** As a reviewer, I want each test ID to point to one row of one design table, so that I can find what a test proves.

Source: `PROGRESS.md` (review nits).

#### Acceptance criteria

1. THE API test that carries `T-5.23` SHALL take a new `T-6` ID at the API level. `T-5.23` stays on its unit test of `planMerge`.
2. THE hook tests that carry `T-5.50` and `T-5.51` SHALL take new `T-6` IDs at the unit level. `T-5.50` and `T-5.51` stay on their component tests.
3. ONLY names SHALL change. NO assertion SHALL change.

### Requirement 14: The end-to-end tests check what their IDs say

**User story:** As a maintainer, I want an end-to-end test to fail when the behavior it names is missing.

Source: `PROGRESS.md` (e2e items). Playwright cannot run in the development environment, so CI runs it.

#### Acceptance criteria

1. T-4.43 SHALL assert that the temporary data directory is removed after the last test.
2. `workflow-down.spec.ts` SHALL have one `test.step` each for F-4.9, F-4.10 and F-4.11, named by those IDs.
3. THE assertion that a high priority request is still `Unassigned` SHALL run only after something has proved that `workflow` would have had time to assign it. It SHALL not rely on a sleep.

### Requirement 15: CI is pinned and does not fail twice

**User story:** As a maintainer, I want CI to run the exact code I reviewed, and to report one failure for one problem.

Source: `PROGRESS.md` (CI items).

#### Acceptance criteria

1. EVERY action in `ci.yml` and `pages.yml` SHALL be pinned by full commit SHA, with its version as a comment. A SHA SHALL be read from GitHub for the exact tag in use, and an annotated tag SHALL be dereferenced to its commit. IF a SHA cannot be read, THEN that action stays on its tag and the reason is recorded.
2. THE upload of `layout-screenshots` SHALL be two steps: one with `if: success()` and `if-no-files-found: error`, and one with `if: failure()` and `if-no-files-found: warn`.
3. NO test and NO other step SHALL change.

### Requirement 16: Scope limits

**User story:** As the project owner, I want Part 6 kept to the items above.

Source: `SPEC.md` sections 1, 9, 13, 14; the owner's request.

#### Acceptance criteria

1. THE part SHALL add no service, no package, no endpoint, no event type and no feature. It changes no rate limit and adds no test-only bypass to production code.
2. NO test SHALL be weakened, skipped or deleted, and no CI step SHALL be edited to turn a check green.
3. Every code task SHALL be built test first: a `test(scope)` commit with the failing test, then a `feat`, `fix` or `refactor` commit. One service is one commit.
4. Part 6 SHALL be built on one branch, `part-6-hardening`, and delivered in one pull request. Each task is one or more local commits.
5. New TypeScript SHALL compile with `strict: true` and contain no `any`.
6. Test names SHALL start with the ID of the test spec they implement in `design.md`.
7. THE owner's request is the approval of these documents. IF a behavior contradicts `SPEC.md` in a way that decision 1 to 4 of `design.md` do not settle, THEN that item stops (STOP case 1).

### Requirement 17: Part 6 completion

**User story:** As the project owner, I want Part 6 to end with documents that are true.

Source: `SPEC.md` sections 7, 8, 14 (Honesty); the owner's request (STEP 3).

#### Acceptance criteria

1. Part 6 SHALL be done WHEN all tests pass with none skipped, coverage is reported against `SPEC.md` section 8 and has not dropped, `npm audit` and `pip-audit` are run and reported, and `PROGRESS.md`, `README.md` and the `docs/` files are true.
2. `PROGRESS.md` SHALL be 25 lines or fewer and list only what is really open.
3. `README.md` SHALL be 120 lines or fewer, keep the 15-section standard, and state numbers only when they were measured and a run can be linked.
4. THE docs SHALL describe the new behavior: the parking and its log lines, how to retry a parked request (restart `history`), the heartbeat, the `WEB_ORIGIN` rule, the `Authorization` rule and the request timeout.
5. NO secret SHALL appear anywhere.
6. THE agent SHALL tick a task only after its tests or verification have passed.
