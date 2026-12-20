# Requirements: Part 5 Branch and Merge

## Introduction

Part 5 is optional. It lets a user branch a draft of a request from any past event, edit the draft through the `history` API, merge the draft back, and resolve a conflict when both sides changed the same field. It covers batches B14 and B15 and tasks 5.1-5.4 of `SPEC.md`: branch (5.1), merge with no conflicts (5.2) and conflict detection (5.3) in `history`, and the conflict resolution screen (5.4) in `web`.

These requirements describe behavior. `design.md` defines the endpoints and response shapes, and must be approved before any code is written.

`SPEC.md` is the master spec. If this document and `SPEC.md` disagree, `SPEC.md` wins and the conflict must be raised before building.

Each requirement lists its source: the `SPEC.md` tasks and sections it comes from, and the user decisions on Part 5.

Not covered: discarding or listing drafts, any screen other than the create and merge controls and the conflict screen, `realtime`, `workflow`, demo mode, and everything in Parts 1 to 4a.

## Glossary

- **history:** the Node, TypeScript and Express service on port 3001. Source of truth for requests and their events.
- **web:** the Next.js (App Router) app on port 3000. It is a single page with no dynamic routes.
- **Live request:** a request with the values that `history` derives from its events now.
- **Branch point:** the past event of a request from which a draft is branched.
- **Draft:** a copy of one request's four editable fields (`title`, `priority`, `status`, `assignee`), started from a branch point. A draft belongs to one request.
- **Changed field:** a side (the draft or the live request) changed a field when its value differs from the value the request had right after the branch point.
- **Conflicting field:** a field that both the draft and the live request changed, to different values.
- **Resolution:** the user's choice for one conflicting field: `mine` (the draft's value) or `theirs` (the live request's value).
- **Merge event:** the ordinary `request.updated` event that a merge appends to the event log.
- **Conflict screen:** the view in `web` where the user resolves conflicting fields. It is part of the single page and is not a route.
- **TrackerClient:** the `web` interface through which components reach `history` (`SPEC.md` section 5).
- **ApiError:** the error body `{ error: { code, message } }` used by every non-2xx response.
- **Actor:** `Alice` or `Bob` when sent by a browser.

## Requirements

### Requirement 1: Branch a draft from a past event and edit it

**User story:** As a user, I want to start a draft from any earlier point in a request's history and change it, so that I can try changes without touching the live request.

Source: task 5.1; sections 3 (Storage), 5 (Data, Persistence), 6, 9 (Fail fast); user decisions on draft edits and draft storage.

#### Acceptance criteria

1. WHEN a draft is branched from an existing event of a request, THE `history` service SHALL create a draft whose four fields hold the values the request had immediately after that event, as derived by the reducer.
2. THE draft SHALL record its request and its branch point.
3. ANY existing event of the request, whatever its type, SHALL be accepted as a branch point.
4. Branching SHALL not change the live request, and SHALL not delete or edit any existing event.
5. IF the request id or the event id is not a UUID, THEN THE `history` service SHALL return 400 `invalid_request`.
6. IF the request does not exist, or the event does not exist or belongs to another request, THEN THE `history` service SHALL return 404 `not_found`.
7. THE `history` service SHALL store drafts in its own files, separate from the event log, as append-only JSONL. Creating or editing a draft SHALL append nothing to the event log and SHALL publish nothing to `realtime`.
8. A draft SHALL survive a clean restart of `history`.
9. THE `history` service SHALL accept the same edits to a draft as to a live request through `PATCH`: any of the four fields, with the same rules, the same trimming, and the same rejection of an edit that changes nothing. A draft SHALL be edited through the `history` API only.
10. Editing a draft SHALL not change the live request.
11. IF the draft does not exist, THEN editing it SHALL return 404 `not_found`. IF the draft is already merged, THEN editing it SHALL return 409 `conflict`.

### Requirement 2: Merge a draft with no conflicts

**User story:** As a user, I want to merge a draft back when nothing clashes, so that my changes reach the live request.

Source: task 5.2; sections 4 (rule 4), 5 (Data, Persistence, Undo), 6, 9 (Fail fast); user decisions on error codes, storage and undo.

#### Acceptance criteria

1. WHEN a draft is merged and no field is a conflicting field, THE `history` service SHALL apply the merge to the live request.
2. A field changed only on the draft SHALL take the draft's value. A field changed only on the live request SHALL keep the live value. A field changed on neither side SHALL be unchanged. A field changed on both sides to the same value SHALL be unchanged.
3. THE merged request SHALL satisfy every rule of the `Request` type in `SPEC.md` section 5: `title` 1-200 characters after trimming and stored trimmed, `assignee` `null` or 1-50 characters after trimming and stored trimmed, and `priority` and `status` from their allowed values. The `history` service SHALL check this before anything is written to the event log.
4. THE merge SHALL be recorded as one ordinary `request.updated` event in the event log, with no new event type, so that the live request can be derived again from its events and `realtime`, `workflow` and `web` need no change. Its `changes` SHALL hold only the fields whose value differs from the live request. Existing events SHALL never be deleted or edited.
5. THE merge SHALL be attributed to the `actor` sent by the browser. A browser SHALL never merge as `workflow`.
6. THE merge event SHALL follow the same rules as every event: the write is serialised with every other write, `history` responds only after the append completes, `seq` increases by 1, the event is published to `realtime` after it is persisted, and the write still succeeds when `realtime` is down.
7. IF the draft does not exist, THEN THE `history` service SHALL return 404 `not_found`.
8. IF the draft has already been merged, THEN THE `history` service SHALL return 409 `conflict`.
9. IF the merge has nothing to apply, THEN THE `history` service SHALL succeed, append no event, and mark the draft merged.
10. THE merge SHALL be undone with the existing undo, which SHALL not change.

### Requirement 3: Detect a conflict and apply resolutions

**User story:** As a user, I want to be told when my draft and the live request changed the same field, and to choose which value wins, so that a merge never silently overwrites someone's change.

Source: tasks 5.3 and 5.4; sections 4 (rule 5), 5, 9 (Fail fast); user decisions on what a conflict is, error codes and resolutions.

#### Acceptance criteria

1. WHEN a draft is merged and the draft and the live request both changed the same field to different values, THE `history` service SHALL treat that field as a conflicting field.
2. Undo events and `workflow` changes on the live request SHALL count as normal changes.
3. A field changed on only one side, or on both sides to the same value, SHALL never be a conflicting field.
4. THE merge request SHALL carry the user's resolution per conflicting field, `mine` or `theirs`. THE `history` service SHALL accept no other value, and SHALL never accept a typed value.
5. WHEN every conflicting field has a resolution, THE `history` service SHALL apply the merge with `mine` taking the draft's value and `theirs` keeping the live value.
6. WHEN any conflicting field has no resolution, THE `history` service SHALL not merge, SHALL append no event, and SHALL leave the live request and the draft unchanged. It SHALL return 409 `conflict`.
7. THE 409 response SHALL list every conflicting field with the value on the live request and the value on the draft, so that `web` does not compute conflicts itself.
8. THE `history` service SHALL work out the conflicting fields again on every merge attempt, and SHALL never trust a list of conflicts sent by a caller.

### Requirement 4: Create, merge and the conflict resolution screen

**User story:** As a user, I want to create a draft, merge it, and when a field clashes, choose which value to keep, so that I can finish the merge.

Source: tasks 5.4; sections 4 (Rules between components in web), 6, 7, 11; Part 4a rules for layout and controls; user decisions on web controls, resolutions, demo mode and optimistic updates.

#### Acceptance criteria

1. THE `web` app SHALL offer exactly three things for drafts: a control to create a draft from an event in a request's history, a control to merge a draft, and the conflict screen. It SHALL have no control to edit a draft.
2. THE `web` app SHALL send the actor chosen in "Viewing as", and SHALL never send `workflow`.
3. THE create and merge controls SHALL wait for `history`. THE app SHALL make no optimistic update. WHILE a call is pending, THE control SHALL show that it is pending and SHALL not be activated again.
4. IN demo mode, THE app SHALL not show the create or merge controls, and `DemoClient` SHALL not change.
5. WHEN a merge returns conflicting fields, THE `web` app SHALL show the conflict screen inside the single page. It SHALL add no route.
6. THE screen SHALL show each conflicting field by name, with the live value and the draft value, as text.
7. FOR each conflicting field, THE screen SHALL let the user choose one of the two shown values.
8. THE screen SHALL not allow the merge to be completed until every conflicting field has a choice. This check is a convenience, and `history` SHALL still enforce the rule.
9. WHEN the user completes the screen, THE `web` app SHALL send the choices to `history` through its `history` client, and SHALL not call `fetch` from a component.
10. WHEN `history` accepts the merge, THE screen SHALL close and the request SHALL show the merged values.
11. IF `history` answers the completed screen with a new list of conflicting fields, THEN THE screen SHALL show the new list and clear the choices.
12. THE user SHALL be able to leave the screen without merging, and nothing SHALL change.
13. THE `web` app SHALL validate every response about drafts and conflicts with zod. IF a response fails validation, THEN THE app SHALL treat it as a failed call and show the existing generic error message.
14. THE conflict data SHALL be server state owned by TanStack Query. THE user's choices SHALL be local state. Neither SHALL be copied into Zustand.
15. User text SHALL be rendered as text only, never as HTML.
16. THE controls and the screen SHALL meet `SPEC.md` section 11: every control has a visible label, everything works with the keyboard and a visible focus state, no meaning is carried by colour alone, and the page reflows without horizontal scrolling at 320 px.
17. THE controls and the screen SHALL follow the Part 4a layout rules: one responsive layout, controls at least 44 px high, and styles from the existing custom properties. THE header region SHALL not change.
18. THE component tests SHALL query by role or label where possible.

### Requirement 5: Zero trust for the new `history` behavior

**User story:** As the owner of `history`, I want every new write to be checked as strictly as the existing ones, so that drafts and merges cannot be used to get around a rule.

Source: tasks 5.1-5.3; sections 4, 5 (error table, check order), 7; user decisions on error codes and the Authorization header.

#### Acceptance criteria

1. EVERY new write SHALL accept only strict bodies. Unknown fields and wrong types SHALL get 400 `invalid_request`.
2. A body over 10 KB SHALL get 413 `payload_too_large`.
3. EVERY new write SHALL count towards the write rate limit, and SHALL get 429 `rate_limited` over it.
4. A browser SHALL send `actor` `Alice` or `Bob` only. The actor `workflow` from a browser SHALL get 400 `invalid_request`.
5. THE `workflow` token SHALL get 403 `forbidden` on every new endpoint, as for any endpoint it may not use (section 4, rule 3).
6. EVERY new write SHALL use the same `Authorization` header rule as `PATCH`: a header that is not the `workflow` token gets 401 `unauthorized` before the body is read.
7. THE `history` service SHALL check in the order of section 5: rate limit, `Authorization` header, body size, body validation, lookup, state check. No check SHALL be skipped because the sender is another service or the caller is on localhost.
8. EVERY non-2xx response SHALL use `ApiError`. An unexpected error SHALL return 500 `internal_error` with a generic body.
9. THE new behavior SHALL add one error code, `conflict` (409), for a merge with unresolved conflicting fields and for an edit or merge of a draft that is already merged. It SHALL use no other new code.

### Requirement 6: Scope limits

**User story:** As the project owner, I want this optional part kept to its four tasks, so that it does not grow into new features.

Source: section 1 (Spec changes), section 2 (Part 5), section 3 (Microservice rules), sections 14, 15, 16; user decisions on storage and demo mode.

#### Acceptance criteria

1. THE part SHALL change `history` and `web` only. It SHALL not change `realtime` or `workflow`.
2. THE part SHALL add no service, no package and no feature that `SPEC.md` does not list or that the user decisions on Part 5 do not name.
3. THE part SHALL not change the `Request` type, an existing endpoint, an existing error code or an existing event type. It adds the `conflict` code, and the list of conflicting fields in the body of that error. Both are changes to `SPEC.md` section 5 that need the user's approval before building.
4. A service SHALL not import code from another service or from `web`. Each keeps its own copy of the types it needs.
5. THE endpoints SHALL be defined in `design.md` and approved before any code is written, as `SPEC.md` requires. The part adds no event type.
6. IF required behavior is missing from `SPEC.md`, or `SPEC.md` contradicts itself, THEN THE agent SHALL stop and propose a spec change, and SHALL edit `SPEC.md` only after the user approves.
7. New TypeScript SHALL compile with `strict: true` and SHALL contain no use of `any`.
8. Test names SHALL start with the ID of the test spec they implement in `design.md`.

### Requirement 7: Part 5 completion

**User story:** As the project owner, I want a clear end to Part 5, so that I know when it is finished.

Source: user decision on completion; sections 8, 13, 14 (Honesty).

#### Acceptance criteria

1. Part 5 SHALL be done WHEN all tests pass, coverage meets `SPEC.md` section 8, and the senior review of the B14 and B15 pull requests is done.
2. THERE SHALL be no junior review for Part 5.
3. Coverage SHALL be reported per area. IF an area is below target, THEN THE agent SHALL list the important untested behavior and ask before writing more tests.
4. THE agent SHALL tick an item only after its verification has passed.
