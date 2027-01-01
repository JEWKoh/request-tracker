# Design: Part 6 Hardening, round 2

Derived from `requirements.md` and `SPEC.md`. If this document and `SPEC.md` disagree, `SPEC.md` wins. Requirement references are written `R<n>.<criterion>`, for example R3.2.

## 1. Scope

### In scope
- `history`: parking in the outbox, the `WEB_ORIGIN` check, the `Authorization` rule on two `POST` endpoints, token length in code points, cancelled response bodies, required `undoes`, a narrow interface for `DraftService`, a linear draft check, one shared JSONL store (tasks 6.2-6.10).
- `realtime`: heartbeat, the `WEB_ORIGIN` check, token length, required `undoes` (6.11-6.13).
- `workflow`: a check that its token rule matches, with one pinning test (6.14).
- `web`: required `undoes` pinned, form and button focus, refetch after a refused undo, one events query key, the `HttpClient` timeout, a `HttpRunsClient` test, test ID corrections (6.15-6.21).
- `tests/e2e` and CI: T-4.43, `workflow-down.spec.ts`, pinned actions, the screenshot upload (6.22-6.25).
- Docs: `PROGRESS.md`, `README.md`, `docs/` (6.26-6.27).

### Not in scope
- A new endpoint, event type, package or service. No change to a rate limit.
- `HttpHealthClient` (R12.4). The Starlette `TestClient` warning that `httpx` is deprecated in favour of `httpx2` stays open, because `httpx2` is not in `SPEC.md` section 15.
- The Part 5 known limits (no list endpoint for drafts, and `theirs` means the live value at merge time).
- The B12 browser check of the status bar with `npm run dev`. Only the user can tick it.

## 2. Technical design

### 2.1 Files that change

| Service | Files | Change |
|---|---|---|
| `history` | `services/Outbox.ts`, `services/WorkflowDelivery.ts`, `services/HttpWorkflowDelivery.ts` | Park after 5 rejections. The delivery result says if `workflow` rejected the event |
| `history` | `config/loadConfig.ts` | Origin check. Token length in code points |
| `history` | `routes/createApp.ts` | One `Authorization` rule for every `POST` |
| `history` | `services/HttpEventPublisher.ts`, `HttpWorkflowDelivery.ts` | `response.body?.cancel()` |
| `history` | `repositories/eventSchema.ts` | `undoes` required on `request.undone` |
| `history` | `services/TrackerService.ts`, `DraftService.ts`, `routes/createApp.ts` | A narrow interface. The linear startup check |
| `history` | new `repositories/JsonlFile.ts`. `JsonlEventStore.ts`, `JsonlDraftStore.ts`, `domain/errors.ts`, `routes/apiError.ts` | Shared store. Typed error |
| `realtime` | new `services/Heartbeat.ts`. `routes/createRealtimeServer.ts`, `server.ts` | Ping and pong |
| `realtime` | `config/loadConfig.ts`, `domain/eventSchema.ts` | Origin check, token length, `undoes` |
| `web` | `features/requests/api/HttpClient.ts`, `features/history/hooks/useUndo.ts`, `useEvents.ts`, `features/realtime/hooks/useLiveEvents.ts`, `features/requests/hooks/useUpdateRequest.ts`, the edit form, the pending buttons, `shared/` | Timeout, refetch, one key, focus |
| `tests/e2e`, `.github/workflows` | `fixtures.ts`, `workflow-down.spec.ts`, `ci.yml`, `pages.yml` | As R14, R15 |

### 2.2 Outbox parking (R1)

```
 attempt --> 202                        --> delivered log, next event, counters reset
         --> 4xx                        --> rejections + 1. At 5: park, skip, next event
         --> network error, 5xx, other  --> rejections = 0, retry after 5 s, same event
```

- `WorkflowDelivery.deliver` returns `{ ok: true }` or `{ ok: false, reason: string, rejected: boolean }`. `rejected` is `true` for a status from 400 to 499 and `false` for everything else. The `reason` is the existing text (`status 422`, or the error name such as `TypeError`), and never includes a header or a body.
- The `Outbox` counts `rejections` for the event at the head of the queue. It keeps the current `attempts` counter for the "delivered after N attempts" line.
- Every failed attempt logs `Delivering event seq N to workflow failed: <reason>.` at warn level. This is the existing line, now written for every attempt and not only the first. The reason is the existing one (`status 503`, or the error name such as `TypeError`). Parking logs `Parked event seq N after 5 rejections by workflow: <reason>. It is retried after history restarts.` at error level. The line has no token and no body. The existing line `Delivered event seq N to workflow after A attempts.` stays.
- A parked event is taken off the in-memory queue and is not written anywhere. `start()` rebuilds the queue from the event log and the delivered log, so a restart retries it.
- The limit (5), the interval (5000 ms) and the timers are constructor arguments, as the interval and the timers already are. Tests pass a `Timers` fake and call the callback by hand.
- The parked event keeps `busy` false for the events behind it. The drain loop moves to the next event without waiting for the interval.

### 2.3 Heartbeat (R2)

- `services/Heartbeat.ts` holds a `Set` of clients that have answered. It takes `{ intervalMs, timers: { setInterval, clearInterval } }`, with the real timers and 30000 as defaults.
- `add(client)` puts the client in the set of answered clients. The `pong` listener does the same.
- A tick goes through the clients of the broadcaster. A client that is not in the answered set is terminated and removed. Every other client is taken out of the answered set and gets `ping()`. A client that is not `OPEN` is skipped.
- `createRealtimeServer` creates the heartbeat, starts it on the server's `listening` event and stops it on its `close` event. `server.ts` already closes the server on stop. The timer is not unref'd: it is cleared, and a test asserts that no timer is left.
- The broadcaster gets one more method for the heartbeat to list its clients. It is a read of the set, and `Broadcaster` keeps `add`, `remove` and `broadcast`.
- `ws` answers a ping with a pong by itself. A test client that must not answer is created with `autoPong: false`.

### 2.4 `WEB_ORIGIN` (R3)

`history` and `realtime` use the regular expression of `workflow`, `https?://(?:[A-Za-z0-9.-]+|\[[0-9A-Fa-f:.]+\])(?::[0-9]{1,5})?`, matched against the whole value. Same message as `load_config.py`. Each service has its own copy (`SPEC.md` section 3), so the two copies need a test each, with the same cases.

### 2.5 `undoes` (R4)

`history` `eventSchema.ts`: `undoes: z.uuid()` in the `request.undone` branch. The `Event` type keeps `undoes?: string`, so the other branches stay unchanged. `realtime`: the `superRefine` also adds an issue when `type` is `request.undone` and `undoes` is missing. `web`: already `z.uuid()`. Only a test is added.

The orchestrator checked that `history` has always written `undoes` on `request.undone`, that the `web` schema already requires it, and that demo data comes from the engine, which sets it. If a stored `request.undone` without `undoes` must keep loading, the item stops (STOP case 2).

### 2.6 `Authorization` on `POST` (R5)

The existing middleware in `createApp.ts` that runs before the body is read becomes:

| Method | No header | A header that is the `workflow` token | Any other header |
|---|---|---|---|
| `PATCH` | browser | `workflow` caller | 401 |
| `POST` (every endpoint) | browser | 403 | 401 |
| `GET`, `HEAD` and `OPTIONS` | browser | as before | as before |

The separate Part 5 rule for the two `POST` draft endpoints is folded into it. `PATCH /drafts/:draftId` keeps its 403 for the `workflow` caller. A header with an empty value is a header, and gets 401.

### 2.7 Token length (R6)

`history` and `realtime` compare `[...value].length` with 32. The error message is unchanged. `workflow` already uses `len(value)` on a Python string, which counts code points.

### 2.8 Cancelled bodies (R7)

After the status is read, `void response.body?.cancel().catch(() => undefined)`. A body that is `null` is skipped by `?.`. The result of the call does not depend on the cancel.

### 2.9 `DraftService` and the startup check (R8)

```ts
// in TrackerService.ts, implemented by TrackerService
export interface DraftWrites {
  // Runs one write after every earlier write. The callback gets the only append that a draft needs.
  exclusive<T>(write: (appendUpdate: (requestId: string, actor: UserActor, changes: Changes) => Promise<Event>) => Promise<T>): Promise<T>
}
```

- `DraftService` takes a `DraftWrites` instead of a `TrackerService`. Its `create`, `edit` and `merge` call `exclusive`, and `merge` appends its one event with `appendUpdate`.
- `runExclusive` and `append` become `private` in `TrackerService`. `exclusive` is the only public way in, and it can append only a `request.updated` event.
- The startup check of drafts (in `createApp`) builds `Map<eventId, Event>` once and looks each draft up by its `branchEventId` and `requestId`. It behaves as before and keeps its messages.

### 2.10 Shared JSONL store (R9)

`repositories/JsonlFile.ts` holds the part that both stores repeat: read the file as bytes, split lines, repair, append, cut back. Each store passes its own `parse(line)` and its own messages.

- **Open.** The file is read as a `Buffer` and decoded line by line with `new TextDecoder('utf-8', { fatal: true })`. A line that does not decode, or does not parse, is corrupt. The last line with no newline is truncated when it is corrupt, and the file is cut back to the end of the last complete line. The number of bytes removed is the difference of the two sizes that `stat` reports. A last line that is complete but has no newline gets one.
- **Size.** After open, `size` comes from `stat`. After each append it grows by the `Buffer.byteLength` of the line that was written, which is exact because the line is the string that was written.
- **Failed write.** The file is cut back with `truncate(path, size)`, where `size` is the real one. If that fails too, the store is broken: it logs once and refuses every later write.
- **Typed error.** `StoreUnavailableError extends ApiError` goes in `domain/errors.ts`, and `ApiError` moves there too (`routes/apiError.ts` re-exports it), because the existing T-4.29 test asserts `toBeInstanceOf(ApiError)` and must stay unchanged. `apiError.ts` maps it to 500 `internal_error` with the generic message as a known error, so it is not logged again on every refused write. `eventLogUnavailable()` and the plain `Error` of `JsonlDraftStore` are replaced by it. `repositories/` and `domain/` import nothing from `routes/`.
- **Tests stay.** Each store keeps its public shape (`open`, `readAll`, `append`) and its log messages, so the existing tests pass unchanged. The existing `fs` injection used by `faultyFiles.ts` stays.

### 2.11 `web` focus (R10)

- **Rejected save.** The edit form re-reads the server's values when the request changes, as it does after an undo or a live event. The fix makes the re-read skip the change that is the rollback of its own optimistic save, so a rejected save does not rebuild the form. The coder finds the cause (a `key`, or an effect that resets the state) and changes only that. The test checks that the same DOM nodes are still in the document after the rejection.
- **Pending buttons.** Decision: the buttons keep `disabled` while pending, and a small hook in `shared/hooks` gives focus back. The hook remembers whether the button had focus when `pending` became true, and calls `focus()` on it when `pending` becomes false, only if the focus is then on `document.body` or nowhere. Reason: the existing tests assert `toBeDisabled()` for pending buttons in many places (Part 5 T-5.50, T-5.52, T-5.56 and others), and `aria-disabled` would make them fail. Changing them would weaken them. The buttons are those that today set `disabled` from a pending flag: the create form submit, Undo, Create draft, Merge draft, Complete merge and Cancel. The coder lists them in the test by role and name.
- A button that leaves the page when its call ends (Merge draft) keeps the Part 5 rule: the focus goes to the Drafts heading.

### 2.12 `web` query key and refetch (R11)

`eventsQueryKey(requestId?)` returns `['events', requestId]` with an id and `['events']` without one, so the live hook invalidates all events with `eventsQueryKey()`. If importing `features/history` from `features/requests` makes an import cycle, the key moves to `shared/lib` and `features/history/index.ts` keeps exporting it. `useUndo` refetches with `refetchQueries` for `eventsQueryKey(requestId)` on a `TrackerError` of kind `api` with code `nothing_to_undo`, in addition to its existing error handling.

### 2.13 `HttpClient` timeout (R12)

`export const REQUEST_TIMEOUT_MS = 10_000`. `HttpClient` gets a third constructor argument `timeoutMs = REQUEST_TIMEOUT_MS`, and every `fetch` call gets `signal: AbortSignal.timeout(this.timeoutMs)`. A `fetch` that rejects on abort goes through the existing network error path. Tests use a `fetch` stub that rejects when its signal aborts, with a timeout of a few milliseconds, so no fake timer is involved. One test spies on `AbortSignal.timeout` to check the default of 10000.

### 2.14 e2e and CI (R14, R15)

- **T-4.43.** The `system` fixture, after `await use(system)` and `system.stop()`, asserts that the temporary directory no longer exists. A failure there fails the run. This is where the last test's cleanup can be checked.
- **`workflow-down.spec.ts`.** The one test keeps its title and gets three `test.step` calls named `F-4.9 ...`, `F-4.10 ...` and `F-4.11 ...`.
- **Unassigned after the outbox tried.** Before the `Unassigned` assertion of F-4.10, the test waits for the `history` outbox to log `Delivering event seq N to workflow failed` for the new request. The failed-attempt log line of task 6.2 is this signal. If the fixture does not capture the output of `history`, the test waits instead for a `GET /runs` request that the page makes after the create and that fails (`page.waitForEvent('requestfailed')`). Neither is a sleep. The coder records which one was used.
- **Pinned actions.** Each SHA is read with `gh api repos/{owner}/{repo}/git/ref/tags/{tag}`. If `object.type` is `tag`, it is dereferenced with `git/tags/{sha}` to the commit. The line reads `uses: owner/repo@<40 hex> # v7`. The real list comes from the two files.
- **Screenshot upload.** The step at `ci.yml` lines 91 to 98 becomes two steps with the same name and path. One has `if: success()` and `if-no-files-found: error`. The other has `if: failure()` and `if-no-files-found: warn`.

### 2.15 Trust boundaries

| Boundary | Rule |
|---|---|
| Browser to `history` | An `Authorization` header is refused on every write, before the body is read (R5) |
| `history` to `workflow` | A 4xx answer is a rejection. The log never holds the token or a body (R1.5) |
| `history` to `realtime` | Unchanged. The response body is cancelled (R7) |
| Browser to `realtime` | Unchanged. A client that does not answer pings is terminated (R2) |
| `history` to its files | A line that is not valid UTF-8 is corrupt (R9.4). Paths still come from configuration |
| Configuration | `WEB_ORIGIN` must be an origin. A token is at least 32 code points (R3, R6) |

### 2.16 Decisions made in this document

Decisions 1 to 4 are the owner's. The others fill gaps, each the smaller choice.

1. **`Authorization` on `POST /requests` and undo (owner).** Follow `SPEC.md` section 4 rule 1: a header where none is accepted is 401, in the same place as for `PATCH`. The check order in section 5 is updated. The `workflow` token keeps getting 403, as on any endpoint it may not use.
2. **Parking (owner).** After 5 failed attempts in a row with a 4xx, the event is parked: it stays in the log, it is skipped, every failed attempt is logged with its `seq` and the reason (no token, no body), and it is not retried until `history` restarts. A network error and a 5xx are never parked.
3. **Heartbeat (owner).** `realtime` pings every connected client every 30 seconds and terminates a client that has not answered with a pong before the next ping.
4. **Injected time (owner).** The clock and the intervals are injected, so tests use a fake clock.
5. **Every 4xx counts, including 408 and 429.** The owner said "a 4xx response". `workflow` has no rate limit, so 429 would come from something in between. A rejected event is parked and waits for a restart. Reason: one rule that is simple to state and to log.
6. **Only an unbroken run of 4xx parks.** Any other answer sets the count to zero. Reason: "5 in a row with a 4xx" read literally, and a flapping `workflow` is not a permanent rejection.
7. **Invalid UTF-8 is a corrupt line.** Reason: decoding it silently changes the stored text, and the size and the logged byte count then differ from the file. The stored log holds only text that `history` wrote, so no valid file is refused.
8. **A domain error for an unwritable store.** The existing `ApiError` lives in `routes/`, so a repository that throws it imports from `routes/`. `StoreUnavailableError` in `domain/` is mapped by `apiError.ts` to the same body. The response does not change.
9. **`DraftWrites.exclusive` hands out one append.** Reason: `DraftService` needs to write under the queue and to append only an update, and a narrower interface hides `append` and `runExclusive` for good.
10. **Focus is given back. `aria-disabled` is not used.** See 2.11.
11. **`realtime` counts token length in code points too.** The owner named `history` and `workflow`. `realtime` has the same `.length` rule, and the rule in `SPEC.md` is one rule for every service.
12. **The heartbeat starts on `listening` and stops on `close`.** A server that never listens has no timer.
13. **T-4.43 and F-4.9 to F-4.11 are existing IDs.** Tasks 6.22 and 6.23 make their tests match their rows in the Part 4 design. They get no `F-6` or `T-6` ID. T-6.57 is the one new e2e ID, for the wait before `Unassigned`.
14. **Part 6 is one branch and one pull request.** This replaces "one pull request per batch" for Part 6 only, by the owner's request.

## 3. Functional test specs

Numbering follows the part: F-6.n and T-6.n. No Part 6 ID existed before. An F row is covered by the API or component test of the same task, written together with the T rows of that task.

| ID | Scenario | Given | When | Then | Task |
|---|---|---|---|---|---|
| F-6.1 | A rejected event is parked | `workflow` answers 422 to the first request | The outbox has tried it 5 times, and a second request was created | The second request is delivered, and the first is not tried again | 6.2 |
| F-6.2 | An outage is not parked | `workflow` is down, or answers 503 | Any number of attempts pass | The event is still retried every 5 seconds, and is delivered when `workflow` answers 202 | 6.2 |
| F-6.3 | A restart retries a parked event | An event is parked | `history` restarts | The event is pending again and gets 5 more attempts | 6.2 |
| F-6.4 | A wrong origin stops `history` | `WEB_ORIGIN` is `http://localhost:3000/` | `history` starts | It refuses with `WEB_ORIGIN must be an http or https origin, such as http://localhost:3000.` | 6.3 |
| F-6.5 | A header on create | A client sends `Authorization: Bearer x` with `POST /requests` | The request arrives | 401 `unauthorized`, whatever the body | 6.4 |
| F-6.6 | A header on undo | The same header on `POST /requests/:id/undo` | The request arrives | 401 `unauthorized`, also for an unknown id | 6.4 |
| F-6.7 | A token of code points | A token of 32 non-ASCII characters | `history` starts | It starts. A token of 31 is refused | 6.5 |
| F-6.8 | A dead connection is closed | A browser is connected and stops answering | Two pings have passed | `realtime` has terminated it and no longer sends to it | 6.11 |
| F-6.9 | A live connection stays | A browser answers every ping | Any number of pings pass | It stays connected and gets each event | 6.11 |
| F-6.10 | A wrong origin stops `realtime` | `WEB_ORIGIN` is `*` | `realtime` starts | It refuses with the same message | 6.12 |
| F-6.11 | A rejected save keeps my text | I edit the title and the save is rejected | The form rolls back | My text is still in the field, and the focus is where it was | 6.16 |
| F-6.12 | A pending button keeps the focus | I press Undo with the keyboard | The call is pending, then answers | Undo has the focus again | 6.16 |
| F-6.13 | A refused undo refreshes the history | Another window already undid the last update | I press Undo | I see the error, and the history shows the undo from the other window | 6.17 |
| F-6.14 | A slow service ends in an error | `history` does not answer | 10 seconds pass | The app shows the generic error, and an edit rolls back | 6.19 |

## 4. Technical test specs

Test names start with the ID, for example `it('T-6.1 ...')`. API tests use supertest with the temp files and fakes of `services/history/tests/support.ts`. Timers are fakes that the test calls by hand, or Vitest fake timers. Source scans read the file as text, as the CSS tests do. Workflow, e2e and CI rows that have no new test are in the tasks.

| ID | Level | Component | Case | Expected | Task |
|---|---|---|---|---|---|
| T-6.1 | Unit | `HttpWorkflowDelivery` | Answers 202, 400, 422, 429, 500, 503, 302 and 200, and a network error | `ok` for 202. `rejected: true` for 400, 422 and 429. `rejected: false` for the others. The reason holds no body | 6.2 |
| T-6.2 | Unit | `Outbox` | A delivery that is rejected every time | 5 attempts, then the event is parked. Any later time passes with no sixth attempt | 6.2 |
| T-6.3 | Unit | `Outbox` | The first event is parked and a second is queued | The second is delivered at once, in `seq` order. The first is not in the delivered log | 6.2 |
| T-6.4 | Unit | `Outbox` | 50 network errors, then 50 answers of 503 | Never parked. One attempt every 5000 ms. Delivered when it succeeds | 6.2 |
| T-6.5 | Unit | `Outbox` | 4 rejections, one 503 or network error, then 4 rejections | Not parked. The count starts again after the error | 6.2 |
| T-6.6 | Unit | `Outbox` | A failed attempt with a token and a body in the fake response. Then the parking | Each failed attempt is logged with the `seq` and the reason. The parking is logged. No line has the token or the body | 6.2 |
| T-6.7 | Unit | `Outbox` | A parked event and a new `Outbox` on the same logs, then `start()` | The event is pending again and gets 5 attempts before it is parked | 6.2 |
| T-6.8 | API | `POST /requests` | An event is parked | The write answers 201 and the event is in the log | 6.2 |
| T-6.9 | Unit | `loadConfig` (`history`) | `http://localhost:3000`, `https://app.example.com`, `http://[::1]:3000`, `http://127.0.0.1:8080` | Accepted | 6.3 |
| T-6.10 | Unit | `loadConfig` (`history`) | A trailing slash, a path, a query, credentials, `*`, `ftp://x`, `localhost:3000`, a port of 6 digits, an empty value | Refused with the message of F-6.4, and the value is not in it | 6.3 |
| T-6.11 | API | `POST /requests` | A wrong bearer token, a value that is not a bearer token, an empty header. A valid, a malformed, an oversized and an invalid body | 401 `unauthorized` for each, and the body is not read | 6.4 |
| T-6.12 | API | `POST /requests/:id/undo` | The same headers, with a known and an unknown id | 401 for each, never 404 or 409 | 6.4 |
| T-6.13 | API | Both endpoints | The rate limit reached with a header. Header with an oversized body. Header with an invalid body | 429 first, then 401, before 413 and 400 | 6.4 |
| T-6.14 | API | Both endpoints | The `workflow` token, with a valid and with a malformed body | 403 `forbidden`, and the body is not read | 6.4 |
| T-6.15 | API | Create, undo, `GET /requests`, `GET /health` | No header. `GET` endpoints with a header | Create 201 and undo 200 as before. The `GET` endpoints answer as before | 6.4 |
| T-6.16 | Unit | `loadConfig` (`history`) | 31 emoji and 32 emoji, 32 accented letters, 31 ASCII and 32 ASCII | 31 code points refused although the UTF-16 length is 62. 32 accepted. ASCII minimum unchanged. Messages unchanged | 6.5 |
| T-6.17 | Unit | `HttpEventPublisher` | A 202, a 500, and a response with no body | `body.cancel` is called once for a body. The result is the same as before | 6.6 |
| T-6.18 | Unit | `HttpWorkflowDelivery` | A 202, a 400, a 503 | `body.cancel` is called once for each | 6.6 |
| T-6.19 | Unit | Both | A `cancel` that rejects | The result does not change and there is no unhandled rejection | 6.6 |
| T-6.20 | Unit | `eventSchema` (`history`) | An undone event without `undoes`, with `undoes`, and a created or updated event with `undoes` | Rejected, accepted, rejected | 6.7 |
| T-6.21 | Unit | `JsonlEventStore` | A stored undone event without `undoes` | Start fails with `Event log line N is corrupt.` and no content | 6.7 |
| T-6.22 | API | `POST /drafts/:draftId/merge` | The draft changed a field and changed it back (was T-5.23) | The field is not in the event. Assertions as in the old test | 6.8 |
| T-6.23 | Unit | `DraftService` | Built with a fake `DraftWrites` and no `TrackerService` | Create, edit and merge work and append one `request.updated` | 6.9 |
| T-6.24 | Type | `TrackerService` | Code outside the class calls `append` or `runExclusive` | A compile error, shown with `@ts-expect-error` and checked by `npm run typecheck` | 6.9 |
| T-6.25 | Unit | Draft startup check | 5000 events and 2000 drafts, with `id` reads counted | The number of reads is at most 4 times events plus drafts. A missing branch event or request still throws | 6.9 |
| T-6.26 | Unit | Shared store | Invalid UTF-8 in a complete line in the middle | Start fails with the line number and no content | 6.10 |
| T-6.27 | Unit | Shared store | Invalid UTF-8 in a last line with no newline | The line is removed and the logged byte count is the bytes removed | 6.10 |
| T-6.28 | Unit | Shared store | A last line cut inside a 3-byte character | The line is removed and the logged byte count equals the file size before minus after | 6.10 |
| T-6.29 | Unit | Shared store | A write that fails part way, after an open with a multi-byte last line, in both stores | The file is cut back to its real size, and the next write starts on a clean line | 6.10 |
| T-6.30 | Unit | Both stores | A write fails and the cut back fails. Then two more writes | A `StoreUnavailableError` for each refused write, once in the log. `apiError` maps it to 500 `internal_error` with no unexpected-error log | 6.10 |
| T-6.31 | Unit | Layering | Every file in `repositories/` and `domain/` | None imports from `routes/` | 6.10 |
| T-6.32 | Unit | `Heartbeat` | Three clients, one tick | Each `OPEN` client gets one ping. A closed client gets none | 6.11 |
| T-6.33 | Unit | `Heartbeat` | A client that pongs between two ticks | It is not terminated, over many ticks | 6.11 |
| T-6.34 | Unit | `Heartbeat` | A client that does not pong | It is terminated and removed at the second tick. Other clients are not touched | 6.11 |
| T-6.35 | Unit | `Heartbeat` | A client added between two ticks | It is not terminated at the next tick, and is terminated at the one after when it stays silent | 6.11 |
| T-6.36 | Integration | `createRealtimeServer` | A real `ws` client with auto pong, and one with `autoPong: false`, with fake timers advanced 30 s twice | The first stays open and receives an event. The second is closed | 6.11 |
| T-6.37 | Integration | `createRealtimeServer` | The server listens, then closes. Then it listens, then stops with `server.ts` stop | The fake timer count is 0 after each close, and none before listening | 6.11 |
| T-6.38 | Unit | `loadConfig` (`realtime`) | The accepted values of T-6.9 | Accepted | 6.12 |
| T-6.39 | Unit | `loadConfig` (`realtime`) | The refused values of T-6.10 | Refused with the same message, with no value in it | 6.12 |
| T-6.40 | Unit | `loadConfig` (`realtime`) | 31 and 32 emoji, 31 and 32 ASCII | As T-6.16 | 6.12 |
| T-6.41 | Unit | `eventSchema` (`realtime`) | An undone event with and without `undoes` | Accepted, rejected | 6.13 |
| T-6.42 | Integration | `POST /publish` | An undone event without `undoes` | 400 `invalid_request` | 6.13 |
| T-6.43 | Unit | `load_config` (`workflow`) | 31 emoji and 32 emoji as a token | 31 refused and 32 accepted. Passes at once: it pins the rule | 6.14 |
| T-6.44 | Unit | `web` event schema | An undone event with and without `undoes`, in one event and in a list | Accepted, rejected. Passes at once: it pins the rule | 6.15 |
| T-6.45 | Component | Edit form | A save that is rejected after typing in each field | The typed values are still shown, and the same DOM nodes are in the document | 6.16 |
| T-6.46 | Component | Edit form | The focus is on the title when the save is rejected | The title still has the focus | 6.16 |
| T-6.47 | Component | Pending buttons | Each button that is disabled while pending, pressed by the keyboard | It is disabled while pending, keeps its accessible name, and has the focus again after. A second click sends no call. If the user moved the focus, it is not taken back | 6.16 |
| T-6.48 | Component | Undo | An undo that answers 409 `nothing_to_undo` | The events of the request are fetched again, and the button shows the new state | 6.17 |
| T-6.49 | Unit | `useUpdateRequest` | A save that finishes | `invalidateQueries` gets `eventsQueryKey(id)` | 6.18 |
| T-6.50 | Unit | `useLiveEvents` | A live event | `invalidateQueries` gets `eventsQueryKey()` | 6.18 |
| T-6.51 | Unit | Source | The files of `web/src` that are not tests | No literal `['events'` outside `useEvents.ts` | 6.18 |
| T-6.52 | Unit | `HttpClient` | A `fetch` stub that rejects when its signal aborts, and a timeout of 20 ms | A `TrackerError` of kind network with the generic message, for each method. An answer in time is not affected | 6.19 |
| T-6.53 | Unit | `HttpClient` | A spy on `AbortSignal.timeout`, and the default constructor | Called with 10000, and every call passes a `signal` | 6.19 |
| T-6.54 | Unit | `HttpRunsClient` | `listRuns` with a stub | `fetch` is called with one argument, the URL | 6.20 |
| T-6.55 | Unit | `useCreateDraft` | No draft client (was T-5.50) | Rejects with a message that is safe to show. Assertions as in the old test | 6.21 |
| T-6.56 | Unit | `useMergeDraft` | No draft client (was T-5.51) | Rejects with a message that is safe to show. Assertions as in the old test | 6.21 |
| T-6.57 | E2E | `workflow-down.spec.ts` | The F-4.10 step, with `workflow` stopped | `Unassigned` is asserted only after the outbox has logged a failed attempt for the request, or the page has made a failed `GET /runs` after the create | 6.23 |
| T-6.58 | Unit | `Heartbeat` | Start, then stop | One timer at the interval, cleared on stop. Was the unit test that also used T-6.37 | 6.11 |
| T-6.59 | Unit | `Heartbeat` | A client is added, answers, and is removed. Another is added and removed | Nothing is retained | 6.11 |
| T-6.60 | Integration | `createRealtimeServer` | A real client connects and closes normally | The heartbeat is told to release it | 6.11 |
| T-6.61 | Component | Edit form | A save is rejected, and a remote change arrives back to the values the save began from | The draft starts again from those values | 6.16 |
| T-6.62 | Unit | `useRestoreFocus` | Pending starts and ends under `StrictMode` | The button has the focus again | 6.16 |
