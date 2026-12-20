# Design: Part 5 Branch and Merge

Derived from the approved `requirements.md` and `SPEC.md`. If this document and `SPEC.md` disagree, `SPEC.md` wins. Requirement references are written `R<n>.<criterion>`, for example R3.6.

## 1. Scope

### In scope
- `history`: branch a draft (task 5.1), edit a draft (task 5.1, see 2.12), merge with no conflicts (5.2), detect conflicts and apply resolutions (5.3).
- `web`: a control to create a draft, a control to merge it, and the conflict screen (5.4).

### Not in scope
- Listing or discarding drafts, a draft owner, and any web control to edit a draft.
- Demo mode. `DemoClient` does not change and the controls are not shown (R4.4).
- `realtime` and `workflow`. The merge is an ordinary `request.updated` event, so neither changes (R2.4, R6.1).
- A new event type. A new package. A new service.

## 2. Technical design

### 2.1 Data flow

```
 web  --POST /requests/:id/drafts-->  history  --append-->  drafts.jsonl      (no event, no publish)
 web  --PATCH /drafts/:id--------->   history  --append-->  drafts.jsonl      (API only, no web control)
 web  --POST /drafts/:id/merge---->   history  --reads-->   events.jsonl + drafts.jsonl
                                              --append-->   events.jsonl      (one request.updated, only if something changes)
                                              --append-->   drafts.jsonl      ('merged' record)
                                              --publish-->  realtime          (existing publisher, after persist)
```

`history` files and layers, all new unless marked changed:

| Layer | File | Content |
|---|---|---|
| `domain/` | `draft.ts` | Types `Fields`, `Draft`, `DraftRecord`, `Conflict`, `Resolutions`. `fieldsAt(events, requestId, eventId)` and `foldDrafts(records)` |
| `domain/` | `merge.ts` | `planMerge(base, mine, theirs, resolutions)`, pure |
| `domain/` | `errors.ts` (changed) | `DraftConflictError` (already merged), `MergeConflictError` (carries the conflicts) |
| `repositories/` | `DraftStore.ts`, `JsonlDraftStore.ts`, `draftSchema.ts` | `DraftReader` and `DraftWriter` interfaces. Append-only JSONL, same open and repair rules as `JsonlEventStore` |
| `services/` | `DraftService.ts` | create, edit, merge |
| `services/` | `TrackerService.ts` (changed) | `runExclusive` and `append` become public. No behavior change |
| `routes/` | `schemas.ts`, `apiError.ts`, `auth.ts`, `createApp.ts` (changed) | Three routes, the new schemas, the `conflict` code, the 401 rule |
| `config/` | `parseArgs.ts` (changed) | `draftsFile` in `--data-dir` |

`web` files, all in existing features: `requests/api` (schemas, `HttpClient` methods, `createDraftClient`, provider), `history/components` (create control, `DraftsPanel`, `ConflictScreen`), `history/hooks`, `shared/hooks/useUiStore.ts` (draft references), `app/globals.css`.

### 2.2 Types

```ts
type Fields = Omit<Request, 'id'>                        // title, priority, status, assignee
type Draft = { id: string; requestId: string; branchEventId: string; values: Fields; merged: boolean }
type Conflict = { field: keyof Fields; mine: Fields[keyof Fields]; theirs: Fields[keyof Fields] }   // mine = draft, theirs = live
type Resolutions = Partial<Record<keyof Fields, 'mine' | 'theirs'>>
type MergeResponse = { draft: Draft; event: Event | null }

// Lines of drafts.jsonl. These are not Events: no seq, no Event.type value.
type DraftRecord =
  | { kind: 'created'; draftId: string; requestId: string; branchEventId: string; values: Fields; actor: UserActor; at: string }
  | { kind: 'edited'; draftId: string; changes: Changes; actor: UserActor; at: string }
  | { kind: 'merged'; draftId: string; eventId: string | null; actor: UserActor; at: string }
```

`draftId` is a UUID from `newId`. `at` comes from the injected clock. `foldDrafts` builds each `Draft` from its records in file order.

### 2.3 Endpoints

| Method and path | Body | Success | Errors |
|---|---|---|---|
| `POST /requests/:id/drafts` | `{ actor, eventId }` | 201 `Draft` | 400, 401, 403, 404, 413, 429 |
| `PATCH /drafts/:draftId` | `{ actor, changes }`, same `changes` as `PATCH /requests/:id` | 200 `Draft` | 400, 401, 403, 404, 409 `conflict`, 413, 429 |
| `POST /drafts/:draftId/merge` | `{ actor, resolutions? }` | 200 `MergeResponse` | 400, 401, 403, 404, 409 `conflict`, 413, 429 |

- `actor` is `Alice` or `Bob`. `eventId` and every id in a path are UUIDs. All bodies are strict zod objects.
- `resolutions` is a strict object whose keys are field names and whose values are `mine` or `theirs`. Omitting it is the same as `{}`.
- A `Draft` from `POST` or `PATCH` has `merged: false`. A merged draft is returned only in `MergeResponse`.

**Merge, 200 with a change:**
```json
{ "draft": { "id": "…", "requestId": "…", "branchEventId": "…",
             "values": { "title": "Fix login", "priority": "high", "status": "open", "assignee": "Bob" }, "merged": true },
  "event": { "id": "…", "seq": 12, "requestId": "…", "type": "request.updated", "actor": "Alice", "at": "…", "changes": { "assignee": "Bob" } } }
```
**Merge, 200 with nothing to apply:** the same, with `"event": null`.

**Merge, 409 with conflicts:**
```json
{ "error": { "code": "conflict", "message": "Some fields changed on both sides.",
             "conflicts": [ { "field": "assignee", "mine": "Bob", "theirs": "on-call" } ] } }
```
`conflicts` lists every conflicting field in the order title, priority, status, assignee, whether or not it has a resolution (R3.7). **Merge or edit of a merged draft, 409:** the same body with no `conflicts` key and the message `This draft is already merged.`

### 2.4 Merge rules

`DraftService.merge` runs inside `runExclusive`, in this order: find the draft (404), refuse a merged draft (409), compute, then write.

1. `base` = `fieldsAt(events, requestId, branchEventId)`: the reducer over the events with `seq` up to the branch point, for that request. `mine` = the draft's values. `theirs` = the live request.
2. `planMerge`, for each field in order:
   - `mine === base`: the draft did not change it. Keep live. (A value set back to the base value is not a change.)
   - `mine !== base` and `theirs === base`: the draft's value goes into `changes`.
   - both changed and `mine === theirs`: nothing to do.
   - both changed and `mine !== theirs`: a conflicting field. `resolutions[field]` `mine` puts the draft's value into `changes`. `theirs` keeps live. A resolution for a field that is not conflicting is ignored. It cannot set any value.
3. If any conflicting field has no resolution, `planMerge` returns all conflicting fields and the service throws `MergeConflictError`. Nothing is written.
4. If `changes` is empty: append the `merged` record with `eventId: null`, respond `event: null`.
5. Otherwise: `tracker.append(requestId, 'request.updated', actor, changes)`, then the `merged` record with that event's id. The event goes through the existing `append`, so it gets the next `seq`, is persisted, then published. `changes` holds only fields that differ from the live request, so the existing undo restores them (R2.10).

"Changed" means a value differs from the base value, so a field changed and changed back counts as not changed. Undo and `workflow` events are part of the live values and need no special case (R3.2).

### 2.5 Storage and persistence

- `drafts.jsonl` is next to `events.jsonl`: `services/history/data/drafts.jsonl` by default, gitignored with the folder. `createApp` takes `draftsFile`. `--data-dir <dir>` also sets `drafts.jsonl` in that directory.
- One JSON object per line, appended and never edited. The records are also kept in memory. Same rules as the event log: writes one at a time, a failed write is cut back to the last complete line, a truncated last line is removed and its bytes logged on startup, and a corrupt line anywhere else stops startup. Each line is checked with a strict zod schema, with the same field rules as `eventSchema`.
- On startup `history` also checks that every draft's request and branch event are in the event log. If not, it stops. Events are never deleted, so this cannot happen in normal use.
- Draft creation, edit and merge run in `tracker.runExclusive`, the same queue as every event write. A merge therefore cannot interleave with a `PATCH` or an undo.
- **Two files, one merge.** The event is written first, then the `merged` record. If the second write fails, `history` returns 500 and the draft stays unmerged. A second merge then finds that the live request already has the draft's values, has nothing to apply, and marks the draft merged. No merge is lost and none is applied twice.
- **Limit of that retry.** The retry is safe only if the live request still holds the merged values. If the merge event was undone before the retry, the live values are back to what they were, so the retry applies the draft again as a second event. If a merged field was edited before the retry, the live value differs from the draft's value, so the retry can report a conflict against the draft's own write. This needs a failed `merged` write followed by an undo or an edit before the second merge. No code guards against it.

### 2.6 Zero trust

Check order for the new writes follows `SPEC.md` section 5: rate limit (429), `Authorization` header (401), body size (413), body validation (400), lookup (404), state check (409). Each is done by `history` for every caller.

| Rule | How |
|---|---|
| Rate limit | The existing `express-rate-limit` already counts every `POST` and `PATCH`. |
| 401 | The existing middleware already answers 401 for a non-`workflow` header on `PATCH`, so it covers `PATCH /drafts/:draftId`. A new middleware on `POST /requests/:id/drafts` and `POST /drafts/:draftId/merge` answers 401 for any header that is not the `workflow` token. It runs before `express.json`. |
| 403 | The existing middleware answers 403 for the `workflow` token on any non-`PATCH` route. A middleware on `PATCH /drafts/:draftId` answers 403 for a `workflow` caller, before `express.json` runs, as for the two `POST` endpoints. A malformed or an oversized body therefore gets 403, not 400 or 413. |
| Actor | Body `actor` is `z.enum(['Alice', 'Bob'])`. `workflow` gets 400. |
| Conflicts | Never read from a request. Computed on every merge attempt from the logs. |
| Values | A resolution is `mine` or `theirs`. No field value is accepted from the caller except in a draft edit, which has the `PATCH` validation. |
| Fail fast | Everything is validated before the first append. Draft values pass the field schemas on edit and on load, so the merged request always satisfies the `Request` rules (R2.3). |
| Errors | `ApiError` for every non-2xx. A 500 is generic, and the cause is logged only on the server. |

The existing 401 gap for `POST /requests` and `POST /requests/:id/undo` (`PROGRESS.md`) is not touched.

### 2.7 Error table for the new endpoints

| Status | `code` | When |
|---|---|---|
| 400 | `invalid_request` | Malformed JSON, unknown fields, wrong types, a non-UUID id, `actor: "workflow"`, a `resolutions` value other than `mine` or `theirs`, empty or no-op `changes` on a draft |
| 401 | `unauthorized` | An `Authorization` header that is not the `workflow` token |
| 403 | `forbidden` | The `workflow` token |
| 404 | `not_found` | Unknown request, event (or an event of another request) or draft |
| 409 | `conflict` | **New.** A merge with conflicting fields that lack a resolution (body has `conflicts`), or an edit or merge of a merged draft |
| 413 | `payload_too_large` | Body over 10 KB |
| 429 | `rate_limited` | Write rate limit exceeded |
| 500 | `internal_error` | Unexpected error, generic body |

### 2.8 `web`

- **Client.** `HttpClient` gets `createDraft(requestId, { actor, eventId }): Promise<Draft>` and `mergeDraft(draftId, { actor, resolutions? }): Promise<MergeResult>`. `MergeResult` is `{ kind: 'merged'; draft; event | null }` or `{ kind: 'conflict'; conflicts }`. A 409 body that parses as the conflict error gives `conflict`. Any other 409 is a `TrackerError`. The interface is `DraftClient`, separate from `TrackerClient`, so `DemoClient` is unchanged. `createDraftClient()` returns `null` when `NEXT_PUBLIC_DEMO === 'true'`, and an `HttpClient` otherwise. `DraftClientProvider` and `useDraftClient` follow `RunsClientProvider`. Every response goes through zod. A `conflicts` item is checked with the schema of its field. An invalid response is a `TrackerError` with the generic message, as for every call.
- **State.** The merge call is a TanStack Query mutation, but the conflicts it returns are not mutation state. They are held in the TanStack query cache, under the key `['draft-conflicts', draftId]`, with `staleTime` and `gcTime` of `Infinity`. A `conflict` result writes the list there with the next `round` number, and a `merged` result or Cancel sets it back to `null`. The user's choices are `useState` in `ConflictScreen`. `useUiStore` gets the draft references the page created, `{ draftId, requestId, branchEventId }`, and nothing else about drafts. After a merge succeeds, the reference is removed and the requests and events queries are invalidated.
- **Create.** `HistoryPanel` shows a button on each event. Its visible text is "Create draft". Its accessible name starts with that text and adds the event's actor and time. Pressing it calls `createDraft` with the "Viewing as" actor and the event id. The button is disabled while the call is pending. On success the page announces "Draft created." in a `role="status"` element. On failure it shows the generic message in a `role="alert"` element.
- **Merge.** A `Drafts` section under the history lists the references for the selected request, each with a "Merge draft" button. The button of every draft is disabled while a merge call is pending and while a conflict screen is open for any draft in the list, so two conflict screens can never be open at once. The list holds the drafts of the selected request, and the page shows one request at a time. The call is `mergeDraft` with no resolutions. `merged` with an event announces "Draft merged." `merged` with no event announces "Nothing to merge." `conflict` opens the screen.
- **Conflict screen.** An inline section in the single page, not a route and not a dialog. Heading "Resolve conflicts", focused when it opens. One `fieldset` per conflicting field, with the field name as legend and two radios: "My draft: <value>" and "Current request: <value>". A `null` assignee shows as "Unassigned". Buttons "Complete merge", disabled until every field has a choice, and "Cancel". Both are disabled while a merge call is pending. Complete calls `mergeDraft` with `{ field: 'mine' | 'theirs' }`. On `merged` the screen closes and focus goes to the "Drafts" heading, because the reference of a merged draft is removed and its Merge control with it. Cancel returns focus to the Merge control of that draft. On a new `conflict` result the screen shows the new list and clears the choices. On an error it stays open, keeps the choices and shows the generic message. Values are React text.
- **No optimistic update.** The list and history change only after `history` answers and the queries are invalidated.
- **CSS.** New rules in `globals.css` use the existing custom properties, 44 px minimum height for controls, and no fixed widths that break 320 px.

### 2.9 Trust boundaries

| Boundary | Rule |
|---|---|
| Browser to `history` | Untrusted. Strict bodies, UUID ids, actor allowlist, `Authorization` rule, rate limit, 10 KB limit, lookups and state checks, in the order of 2.6. |
| `workflow` to `history` | The `workflow` token gets 403 on every new endpoint. |
| `history` to `drafts.jsonl` | The path comes from configuration or `--data-dir`, never from a request. Every line is validated on startup, and a bad line stops the start. |
| `history` to `events.jsonl` | Only through the existing `append`. No new event type, no new field. |
| `history` to `realtime` | Only the merge event, through the existing publisher after it is persisted. `realtime` down does not fail the merge. |
| `history` to `web` | `web` validates every draft and conflict response with zod. A failure is a generic error. |
| Inside `web` | Resolutions are `mine` or `theirs`. `web` does not compute conflicts. User text is rendered as text. |
| Between services | No imports. `web` keeps its own copy of the types. |

### 2.10 Clash check on separate draft files (storage decision)

- **Section 3 (storage and "only `history` changes request state"):** no clash. `drafts.jsonl` is append-only JSONL owned by `history`. Drafts are not requests. The event log stays the only source of request state.
- **Seq rules (global, from 1, +1):** no clash, because draft records are not `Event`s and carry no `seq`. The merge event takes the next global `seq` like any other. Part 4 load checks and the `web` gap rule see an ordinary event.
- **`--data-dir` and the data file rule (section 5, Configuration):** `drafts.jsonl` joins `events.jsonl` and `delivered.jsonl`. The existing `parseArgs` test T-4.2 changes (2.11).
- **Two files:** there is no cross-file transaction. 2.5 gives the order and the retry that make this safe.
- **Merge not visible in history:** the merge event is an ordinary `request.updated`. The history panel cannot tell it from an edit. This follows from the decision.

### 2.11 Existing tests that change

- `parseArgs.test.ts` T-4.2 expects exactly two files from `--data-dir`. It now expects three. Only the expected object changes.
- No other existing assertion changes. The reducer, `buildUndo`, the existing routes, the `TrackerClient` contract tests and `DemoClient` are not edited.

### 2.12 Decisions made in this document

These fill gaps that the user decisions leave open. Each is the smaller choice.
- **Draft edit in task 5.1.** No task in `SPEC.md` names it. It is built with branching because conflicts cannot exist without it.
- **No list endpoint.** `web` knows only the drafts that this page created. After a reload, `web` cannot offer to merge them. The API still can.
- **One request, many drafts.** A draft belongs to one request. A request, or an event, can have several drafts. A draft has no owner and cannot be discarded.
- **Editing a merged draft** is a 409 `conflict`, because the merged draft is "already merged".
- **A conflict list holds all conflicting fields**, so the screen can show a fresh list when the live request changed between two attempts.
- **Known limit.** `theirs` means the live value at merge time. If the live value changes after the screen was shown and before it is completed, a field that already has a choice takes the newer live value. A field that became conflicting and has no choice comes back as a new conflict.

## 3. Functional test specs

Numbering follows the part: F-5.n and T-5.n. No Part 5 ID existed before. An F row is covered by the API test or component test of the same task, and written together with the T rows of that task.

| ID | Scenario | Given | When | Then | Task |
|---|---|---|---|---|---|
| F-5.1 | Branch from a past event | A request created as `low`, later changed to `high` | I create a draft from the creation event through the API | The draft shows `low`, and the live request still shows `high` | 5.1 |
| F-5.2 | Edit a draft | A draft exists | I change its status to `in_progress` through the API | The draft shows it, and the live request and history do not change | 5.1 |
| F-5.3 | Merge with no conflicts | A draft changed the status, and the live request changed the priority since | I merge | The live request has both changes, and history shows one new update by me | 5.2 |
| F-5.4 | Nothing to merge | A draft with no change | I merge | It succeeds, no event is added, and the draft is merged | 5.2 |
| F-5.5 | Merge twice | A merged draft | I merge or edit it again | I get a `conflict` error, and nothing changes | 5.2 |
| F-5.6 | Undo a merge | A merge changed the status | I press Undo | The status returns to its value before the merge | 5.2 |
| F-5.7 | Same value on both sides | The draft and the live request both set the priority to `high` | I merge | It succeeds with no conflict, and the priority is `high` | 5.3 |
| F-5.8 | Conflict is reported | The draft and the live request set different assignees | I merge with no resolutions | I get a `conflict` error that lists the assignee with both values. Nothing changes | 5.3 |
| F-5.9 | Resolve through the API | The same conflict | I merge with `assignee: theirs` | The live assignee stays, and no event is added for that field | 5.3 |
| F-5.10 | Create a draft in the app | A request is selected and its history is shown | I press "Create draft" on an event | "Draft created." is announced, and the Drafts section lists it with "Merge draft" | 5.4 |
| F-5.11 | Merge in the app | A draft with no conflicting field | I press "Merge draft" | "Draft merged." is announced, and the request shows the merged values | 5.4 |
| F-5.12 | See the conflict | The draft and the live request set different assignees | I press "Merge draft" | "Resolve conflicts" shows Assignee with "My draft" and "Current request" values, and "Complete merge" is disabled | 5.4 |
| F-5.13 | Resolve in the app | The conflict screen is open | I choose "My draft" and press "Complete merge" | The screen closes, and the request shows my value | 5.4 |
| F-5.14 | Leave the screen | The conflict screen is open | I press "Cancel" | The screen closes, and nothing changes. I can merge again | 5.4 |
| F-5.15 | Wait for the server | A merge call has not answered yet | I look at the list | It shows the old values, and "Merge draft" is disabled until the answer | 5.4 |
| F-5.16 | Demo mode | The demo is open | I look at the history | There is no "Create draft" and no Drafts section | 5.4 |

## 4. Technical test specs

Test names start with the ID, for example `it('T-5.1 returns the values after a created event')`. API tests use supertest with the temp files and fakes of `services/history/tests/support.ts`. CSS tests read `globals.css` as text, as in Part 4a.

| ID | Level | Component | Case | Expected | Task |
|---|---|---|---|---|---|
| T-5.1 | Unit | `fieldsAt` | The branch point is a created, an updated or an undone event | The four values right after that event | 5.1 |
| T-5.2 | Unit | `fieldsAt` | An event of another request, or an unknown id | `null` | 5.1 |
| T-5.3 | Unit | `foldDrafts` | A created, two edited and a merged record | One `Draft` with the edited values and `merged: true`. Records of two drafts stay apart | 5.1 |
| T-5.4 | Unit | `JsonlDraftStore` | Append, close, open again | The same records, in order | 5.1 |
| T-5.5 | Unit | `JsonlDraftStore` | A truncated last line, and a last line with no newline | The line is removed and the bytes are logged, and the other gets a newline | 5.1 |
| T-5.6 | Unit | `JsonlDraftStore` | A corrupt line in the middle, an unknown field, an invalid value | Startup throws a message with the line number and no line content | 5.1 |
| T-5.7 | Integration | `createApp` | A draft whose request or branch event is not in the event log | Startup throws | 5.1 |
| T-5.8 | API | `POST /requests/:id/drafts` | A valid body | 201 with exactly `id`, `requestId`, `branchEventId`, `values`, `merged: false`. `values` are those at the branch point | 5.1 |
| T-5.9 | API | `POST /requests/:id/drafts` | After a create | `GET /requests`, the events and `events.jsonl` are unchanged, and the publisher is not called | 5.1 |
| T-5.10 | API | `POST /requests/:id/drafts` | A non-UUID request id or `eventId`. An unknown request, an unknown event, an event of another request | 400 for the first. 404 for the others | 5.1 |
| T-5.11 | API | `POST /requests/:id/drafts` | An unknown field, a wrong type, no `eventId`, `actor` `workflow` or another name | 400 `invalid_request` | 5.1 |
| T-5.12 | API | `PATCH /drafts/:draftId` | Valid changes, with spaces around title and assignee, a 200 and a 201 character title, a 50 and a 51 character assignee, `assignee: null` | 200 `Draft` with trimmed values. 201 and 51 give 400 | 5.1 |
| T-5.13 | API | `PATCH /drafts/:draftId` | Changes equal to the draft, empty `changes`, an unknown field, `actor` `workflow`, a non-UUID id. An unknown draft | 400 for the first five. 404 for the last | 5.1 |
| T-5.14 | API | `PATCH /drafts/:draftId` | After an edit | The live request and the event log are unchanged, and nothing is published | 5.1 |
| T-5.15 | API | Create and edit | A body over 10 KB | 413 `payload_too_large` | 5.1 |
| T-5.16 | API | Create and edit | More writes than the limit | 429 `rate_limited`, and drafts count towards the same limit as other writes | 5.1 |
| T-5.17 | API | Create and edit | An `Authorization` header with a wrong token or another service's token, and a malformed body | 401 `unauthorized`, not 400. The body is not read | 5.1 |
| T-5.18 | API | Create and edit | The `workflow` token | 403 `forbidden`, also with an invalid, a malformed or an oversized body on edit. A caller with no header still gets 400 and 413 | 5.1 |
| T-5.19 | API | Create | Two faults at once: invalid body and unknown request. Oversized body and invalid content. Header and invalid body | The first fault in the order 429, 401, 413, 400, 404 wins | 5.1 |
| T-5.20 | Unit | `parseArgs` | `--data-dir` with a directory, and no argument | `draftsFile` is `drafts.jsonl` in the directory. No argument gives `{}` | 5.1 |
| T-5.21 | Unit | `planMerge` | Each field changed only on the draft, only on live, on neither | Only the draft-only fields are in `changes` | 5.2 |
| T-5.22 | Unit | `planMerge` | The draft changed nothing | Empty `changes`, no conflicts | 5.2 |
| T-5.23 | Unit | `planMerge` | The draft set a field back to its base value while live changed it | The field is not in `changes`, and there is no conflict | 5.2 |
| T-5.24 | API | `POST /drafts/:draftId/merge` | No conflicts | 200 `{ draft: merged, event }`. The event is `request.updated` by the body actor, with the next `seq`, and `changes` has only fields that differ from live. `GET /requests` shows the result | 5.2 |
| T-5.25 | API | `POST /drafts/:draftId/merge` | Nothing to apply | 200 with `event: null`, the draft is merged, and the event log is unchanged | 5.2 |
| T-5.26 | API | Merge and edit | A merged draft | 409 `conflict` without `conflicts`, and the log is unchanged | 5.2 |
| T-5.27 | API | `POST /drafts/:draftId/merge` | A merge with a change | The publisher gets the event once, after it is persisted. A publisher that fails still gives 200 | 5.2 |
| T-5.28 | API | `POST /drafts/:draftId/merge` | An unknown draft. A non-UUID id. An unknown field, `actor` `workflow`, a `resolutions` value `ours` | 404, 400, 400 | 5.2 |
| T-5.29 | API | `POST /drafts/:draftId/merge` | A body over 10 KB. More writes than the limit. A wrong header. The `workflow` token | 413, 429, 401 before the body is read, 403 | 5.2 |
| T-5.30 | API | Merge and `PATCH` | A merge and a `PATCH` sent together. Two merges of one draft sent together | Both writes finish and `seq` has no gap. One merge gets 200 with an event and the other 409 | 5.2 |
| T-5.31 | API | `POST /drafts/:draftId/merge` | The event append fails | 500 generic body, no event, the draft is not merged | 5.2 |
| T-5.32 | API | `POST /drafts/:draftId/merge` | The event is written and the `merged` record fails. Then a second merge | 500 first. The second gives 200 with `event: null` and the draft is merged. The log has one merge event | 5.2 |
| T-5.33 | API | Restart | Create, edit and merge, then open the app again on the same files | The draft is merged with the same values, and the live request is the same | 5.2 |
| T-5.34 | API | `POST /requests/:id/undo` | After a merge | The merged fields return to their values before the merge. Existing `buildUndo` and reducer tests pass unchanged | 5.2 |
| T-5.35 | Unit | `planMerge` | Both sides changed a field to different values | `conflicts` has the field with `mine` and `theirs`. No `changes` | 5.3 |
| T-5.36 | Unit | `planMerge` | Both sides changed a field to the same value | No conflict, and the field is not in `changes` | 5.3 |
| T-5.37 | Unit | `planMerge` | A resolution `mine`, a resolution `theirs`, and a resolution for a field that is not conflicting | `mine` is in `changes`. `theirs` is not. The third is ignored | 5.3 |
| T-5.38 | Unit | `planMerge` | Two conflicting fields and a resolution for one | `conflicts` has both, in field order | 5.3 |
| T-5.39 | API | `POST /drafts/:draftId/merge` | A conflict and no resolutions | 409 `conflict` with `error.conflicts` as in 2.3. The draft and the log are unchanged | 5.3 |
| T-5.40 | API | `POST /drafts/:draftId/merge` | The live side changed through a `workflow` event, and through an undo | Each is a conflict with a differing draft value | 5.3 |
| T-5.41 | API | `POST /drafts/:draftId/merge` | A resolution for every conflicting field | 200. The event has the `mine` fields only. The `theirs` fields keep the live value | 5.3 |
| T-5.42 | API | `POST /drafts/:draftId/merge` | A resolution for one of two conflicting fields | 409 with both fields listed. Nothing is written | 5.3 |
| T-5.43 | API | `POST /drafts/:draftId/merge` | The live request changes between two attempts. A body with a typed value as resolution | The second attempt shows the new live value in `theirs`. The typed value gives 400 | 5.3 |
| T-5.44 | Unit | `web` schemas | A draft and a merge response. An unknown field. A conflict error body. A conflict with an unknown field name or a value of the wrong type | The first and the conflict body parse. The others are rejected | 5.4 |
| T-5.45 | Unit | `HttpClient.createDraft` | A fake `fetch` | `POST /requests/:id/drafts` with `{ actor, eventId }` and a JSON header. Returns the parsed `Draft` | 5.4 |
| T-5.46 | Unit | `HttpClient.mergeDraft` | 200 with an event, 200 with `null`, 409 with `conflicts`, 409 without | `merged`, `merged`, `conflict`, and a `TrackerError` with status 409 and code `conflict` | 5.4 |
| T-5.47 | Unit | `HttpClient` draft calls | An invalid response, a network error, and a development-only log check | A `TrackerError` with the generic message, and no output outside development | 5.4 |
| T-5.48 | Unit | `createDraftClient` | `NEXT_PUBLIC_DEMO` is `true`, and is not | `null`, and an `HttpClient`. The `TrackerClient` contract tests for `HttpClient` and `DemoClient` pass unchanged | 5.4 |
| T-5.49 | Component | `HistoryPanel` | A request with three events | One button per event, found by role, with a distinct accessible name that starts with "Create draft" | 5.4 |
| T-5.50 | Component | Create draft | Press the button. Then a success, and a failure | The client gets the "Viewing as" actor and the event id. The button is disabled while pending. "Draft created." and a Merge control, or the generic message and no Merge control | 5.4 |
| T-5.51 | Component | `DraftsPanel` | Press "Merge draft". A result with an event, and with `null` | "Draft merged.", or "Nothing to merge.". The reference is removed. The requests and events queries are invalidated | 5.4 |
| T-5.52 | Component | `DraftsPanel` | A merge call that has not answered | The list shows the old values. The button is disabled until the answer | 5.4 |
| T-5.53 | Component | `HistoryPanel` | No draft client, as in demo mode | No "Create draft" button and no Drafts section | 5.4 |
| T-5.54 | Component | `ConflictScreen` | A `conflict` result | The screen shows in the page with no route change. The heading has focus. Each field name, "My draft" and "Current request" values show as text | 5.4 |
| T-5.55 | Component | `ConflictScreen` | Two conflicting fields. A `null` assignee | One fieldset per field with a legend and two radios, found by role and label. "Complete merge" is disabled until both have a choice. `null` shows as "Unassigned" | 5.4 |
| T-5.56 | Component | `ConflictScreen` | Choose and complete | The client gets `{ field: 'mine' \| 'theirs' }` for each field. The screen closes. Focus goes to the "Drafts" heading. "Complete merge" and "Cancel" are disabled while the call is pending | 5.4 |
| T-5.57 | Component | `ConflictScreen` | Complete, and `history` answers with a new `conflict` list | The new list shows and the choices are cleared | 5.4 |
| T-5.58 | Component | `ConflictScreen` | Complete, and the call fails or the response is invalid | The generic message shows, the screen stays and the choices stay | 5.4 |
| T-5.59 | Component | `ConflictScreen` | Press "Cancel" | The screen closes and the client is not called | 5.4 |
| T-5.60 | Component | `ConflictScreen` | A value that looks like HTML | Shown as text. No element is created from it | 5.4 |
| T-5.61 | Component | State | After a conflict and a choice | `useUiStore` holds only draft references, with no conflict values and no choices | 5.4 |
| T-5.62 | CSS | `globals.css` | The new rules | Controls have at least 44 px height, colours come from custom properties, and no rule adds a fixed width that breaks 320 px. The existing header tests pass unchanged | 5.4 |
| T-5.63 | Unit | `JsonlDraftStore` | A write fails, and cutting the file back also fails. Then two more writes | The first write rejects with the disk error. Both later writes are refused, and the file and the records are not touched again. One error is logged, without draft content | 5.1 |
| T-5.64 | Component | `DraftsPanel` | A conflict screen is open for one of two drafts. A merge call is pending | The Merge button of the other draft is disabled, and a click on it makes no call. Only one conflict screen shows. After Cancel, or after the answer, the buttons that are left are enabled | 5.4 |
