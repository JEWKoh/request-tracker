# Requirements: Part 5 Branch and Merge

## Introduction

Part 5 is optional. It lets a user branch a draft of a request from any past event, merge the draft back, and resolve a conflict when both sides changed the same field. It covers batches B14 and B15 and tasks 5.1-5.4 of `SPEC.md`: branch (5.1), merge with no conflicts (5.2) and conflict detection (5.3) in `history`, and the conflict resolution screen (5.4) in `web`.

`SPEC.md` says Part 5 has no API contract yet, and that its `design.md` must define the endpoints and event types and be approved before any code is written. These requirements therefore describe behavior only. They name no endpoint, event type or response shape.

Several points in Part 5 are unclear or clash with an existing rule. They are not decided here. They are listed as questions at the end, and the requirements that depend on them point to the question.

`SPEC.md` is the master spec. If this document and `SPEC.md` disagree, `SPEC.md` wins and the conflict must be raised before building.

Each requirement lists its source: the `SPEC.md` tasks and sections it comes from.

Not covered: editing a draft, discarding a draft, any screen other than the conflict screen, demo mode, `realtime` and `workflow` (see Q1, Q5 and Q7), and everything in Parts 1 to 4a.

## Glossary

- **history:** the Node, TypeScript and Express service on port 3001. Source of truth for requests and their events.
- **web:** the Next.js (App Router) app on port 3000. It is a single page with no dynamic routes.
- **Live request:** a request with the values that `history` derives from its events now.
- **Branch point:** the past event of a request from which a draft is branched.
- **Draft:** a copy of one request's four editable fields (`title`, `priority`, `status`, `assignee`), started from a branch point. What a draft is and how it gets changes is open (Q1).
- **Merge:** applying a draft's changes to its live request.
- **Conflicting field:** a field that both the live request and the draft changed since the branch point. What counts as "changed" is open (Q2).
- **Resolution:** the user's choice, for one conflicting field, of the value the merged request will hold.
- **Conflict screen:** the view in `web` where the user resolves conflicting fields. It is part of the single page and is not a route.
- **TrackerClient:** the `web` interface through which components reach `history` (`SPEC.md` section 5).
- **ApiError:** the error body `{ error: { code, message } }` used by every non-2xx response.
- **Actor:** `Alice` or `Bob` when sent by a browser.

## Requirements

### Requirement 1: Branch a draft from a past event

**User story:** As a user, I want to start a draft from any earlier point in a request's history, so that I can try changes without touching the live request.

Source: task 5.1; sections 5 (Data, history, Persistence), 6 (history is the source of truth), 9 (Fail fast).

#### Acceptance criteria

1. WHEN a draft is branched from an existing event of a request, THE `history` service SHALL create a draft whose four fields hold the values the request had immediately after that event, as derived by the reducer.
2. THE draft SHALL record its request and its branch point.
3. ANY existing event of the request, whatever its type, SHALL be accepted as a branch point.
4. Branching SHALL not change the live request, and SHALL not delete or edit any existing event.
5. IF the request id or the event id is not a UUID, THEN THE `history` service SHALL return 400 `invalid_request`.
6. IF the request does not exist, or the event does not exist or belongs to another request, THEN THE `history` service SHALL return 404 `not_found`.
7. A draft SHALL survive a clean restart of `history`.
8. See Q1 for what a draft is, and Q5 for where it is stored.

### Requirement 2: Merge a draft with no conflicts

**User story:** As a user, I want to merge a draft back when nothing clashes, so that my changes reach the live request.

Source: task 5.2; sections 4 (rule 4), 5 (Data, Persistence, Undo), 6, 9 (Fail fast).

#### Acceptance criteria

1. WHEN a draft is merged and no field is a conflicting field, THE `history` service SHALL apply the merge to the live request.
2. A field changed only on the draft SHALL take the draft's value. A field changed only on the live request SHALL keep the live value. A field changed on neither side SHALL be unchanged.
3. THE merged request SHALL satisfy every rule of the `Request` type in `SPEC.md` section 5: `title` 1-200 characters after trimming and stored trimmed, `assignee` `null` or 1-50 characters after trimming and stored trimmed, and `priority` and `status` from their allowed values. The `history` service SHALL check this before anything is written to the event log.
4. THE merge SHALL be recorded in the event log, so that the live request can be derived again from its events. Existing events SHALL never be deleted or edited.
5. THE merge SHALL be attributed to the `actor` sent by the browser. A browser SHALL never merge as `workflow`.
6. THE merge event SHALL follow the same rules as every event: the write is serialised, `history` responds only after the append completes, `seq` increases by 1, the event is published to `realtime` after it is persisted, and the write still succeeds when `realtime` is down.
7. IF the draft does not exist, THEN THE `history` service SHALL return 404 `not_found`.
8. IF the draft has already been merged, or the merge would change nothing, THEN see Q3 for the error.
9. See Q5 for the event type, and Q6 for undo.

### Requirement 3: Detect a conflict

**User story:** As a user, I want to be told when my draft and the live request changed the same field, so that a merge never silently overwrites someone's change.

Source: task 5.3; sections 4 (rule 5), 5, 9 (Fail fast).

#### Acceptance criteria

1. WHEN a draft is merged and the draft and the live request both changed the same field since the branch point, THE `history` service SHALL treat that field as a conflicting field.
2. WHEN any field is a conflicting field, THE `history` service SHALL not merge, SHALL append no event, and SHALL leave the live request and the draft unchanged.
3. THE response SHALL list every conflicting field with the value on the live request and the value on the draft, so that `web` does not compute conflicts itself.
4. THE `history` service SHALL work out the conflicting fields again on every merge attempt, and SHALL never trust a list of conflicts sent by a caller.
5. A field changed on only one side SHALL never be a conflicting field.
6. See Q2 for what "changed" means, and Q3 for the status and code of the response.

### Requirement 4: Conflict resolution screen

**User story:** As a user, I want to see each conflicting field and choose which value to keep, so that I can finish the merge.

Source: task 5.4; sections 4 (Rules between components in web), 6, 7, 11; Part 4a rules for layout and controls.

#### Acceptance criteria

1. WHEN a merge reports conflicting fields, THE `web` app SHALL show the conflict screen inside the single page. It SHALL add no route.
2. THE screen SHALL show each conflicting field by name, with the live value and the draft value, as text.
3. FOR each conflicting field, THE screen SHALL let the user choose one of the two shown values.
4. THE screen SHALL not allow the merge to be completed until every conflicting field has a choice. This check is a convenience, and `history` SHALL still enforce the rule.
5. WHEN the user completes the screen, THE `web` app SHALL send the choices to `history` through `TrackerClient`, and SHALL not call `fetch` from a component.
6. WHEN `history` accepts the merge, THE screen SHALL close and the request SHALL show the merged values.
7. THE user SHALL be able to leave the screen without merging, and nothing SHALL change.
8. THE `web` app SHALL validate every response about conflicts with zod. IF a response fails validation, THEN THE app SHALL treat it as a failed call and show the existing generic error message.
9. THE conflict data SHALL be server state owned by TanStack Query. THE user's choices SHALL be local state. Neither SHALL be copied into Zustand.
10. User text SHALL be rendered as text only, never as HTML.
11. THE screen SHALL meet `SPEC.md` section 11: every control has a visible label, everything works with the keyboard and a visible focus state, no meaning is carried by colour alone, and the page reflows without horizontal scrolling at 320 px.
12. THE screen SHALL follow the Part 4a layout rules: one responsive layout, controls at least 44 px high, and styles from the existing custom properties. THE header region SHALL not change.
13. THE component tests SHALL query by role or label where possible.
14. See Q4 for how the choices are applied, Q7 for demo mode and Q8 for optimistic updates.

### Requirement 5: Zero trust for the new `history` behavior

**User story:** As the owner of `history`, I want every new write to be checked as strictly as the existing ones, so that drafts and merges cannot be used to get around a rule.

Source: tasks 5.1-5.3; sections 4, 5 (error table, check order), 7.

#### Acceptance criteria

1. EVERY new write SHALL accept only strict bodies. Unknown fields and wrong types SHALL get 400 `invalid_request`.
2. A body over 10 KB SHALL get 413 `payload_too_large`.
3. EVERY new write SHALL count towards the write rate limit, and SHALL get 429 `rate_limited` over it.
4. A browser SHALL send `actor` `Alice` or `Bob` only. The actor `workflow` from a browser SHALL get 400 `invalid_request`.
5. THE `workflow` token SHALL get 403 `forbidden` on every new endpoint, as for any endpoint it may not use (section 4, rule 3).
6. THE `history` service SHALL check in the order of section 5: rate limit, body size, body validation, lookup, state check. No check SHALL be skipped because the sender is another service or the caller is on localhost.
7. EVERY non-2xx response SHALL use `ApiError`. An unexpected error SHALL return 500 `internal_error` with a generic body.
8. THE new behavior SHALL use only the error codes in the `SPEC.md` section 5 table, until the user approves a change (Q3).
9. See Q9 for an `Authorization` header on a new endpoint.

### Requirement 6: Scope limits

**User story:** As the project owner, I want this optional part kept to its four tasks, so that it does not grow into new features.

Source: section 1 (Spec changes), section 2 (Part 5), section 3 (Microservice rules), sections 14, 15, 16.

#### Acceptance criteria

1. THE part SHALL change `history` and `web` only. Any change to `realtime` or `workflow` SHALL wait for the user's decision (Q5).
2. THE part SHALL add no service, no package and no feature that `SPEC.md` does not list.
3. THE part SHALL not change the `Request` type, an existing endpoint, an existing error code or an existing event type without the user's approval. Section 5 says these are not to be changed without approval.
4. A service SHALL not import code from another service or from `web`. Each keeps its own copy of the types it needs.
5. THE endpoints and event types SHALL be defined in `design.md` and approved before any code is written, as `SPEC.md` requires.
6. IF required behavior is missing from `SPEC.md`, or `SPEC.md` contradicts itself, THEN THE agent SHALL stop and propose a spec change, and SHALL edit `SPEC.md` only after the user approves.
7. New TypeScript SHALL compile with `strict: true` and SHALL contain no use of `any`.
8. Test names SHALL start with the ID of the test spec they implement in `design.md`.

## Questions

Nothing below is decided. Each point needs the user's answer before `design.md`. Where the answer changes `SPEC.md`, section 1 (Spec changes) applies.

**Q1. What is a draft, and how does it get changes?**
Tasks 5.1-5.4 branch a draft, merge it and show conflicts. No task edits a draft, lists drafts or starts a merge from `web`, and task 5.4 is only the conflict screen. Without a way to change a draft, no conflict can happen. Also open: whether a draft covers one request or the whole tracker (event `seq` is global), whether one event can have several drafts, whether a draft has an owner, and whether a draft can be discarded. Which task covers these, or does `SPEC.md` need new tasks?

**Q2. What does "changed the same field" mean?**
The options are comparing values with the value at the branch point, or looking at which events touched the field. Both sides setting the same new value could be a conflict or not. A field changed and then changed back, a change by `workflow` (for example `on-call`) and a change by undo may or may not count.

**Q3. Which status and `code` do the new errors use?**
The section 5 table has no code for a merge with conflicts, a draft that was already merged, or a merge that changes nothing. `precondition_failed` is defined only for a `workflow` write. The table says not to change it without approval. Which codes should be used, or should the table change?

**Q4. How does `history` accept the user's choices?**
Task 5.2 merges with no conflicts and task 5.3 only detects conflicts. No task has `history` accept resolutions, yet task 5.4 needs it. Also open: whether a user may type a third value or only pick one of the two, and what happens when the live request changes again between showing the screen and completing it.

**Q5. Where do drafts and merges live, and which event types are added?**
`Event.type` has three values, and section 5 says not to change it without approval. Part 5 says `design.md` defines the event types. A new type touches several rules. `realtime` `POST /publish` and `workflow` `POST /events` validate strictly, so they reject an unknown type. `web` discards an event that fails zod validation. Part 4 load checks require contiguous `seq` and fixed fields. If draft events share the global log, they use `seq` and trigger the gap and refetch rule in section 6. Are the new event types approved, and may `realtime` change? Or should drafts be stored outside the event log, which changes the JSONL-only storage in section 3?

**Q6. Can a merge be undone?**
Undo targets the latest `request.updated` event, and creation and undo events cannot be undone. Should a merge count as an update that undo can reverse, or should it be excluded?

**Q7. Does demo mode support Part 5?**
`TrackerClient` has one method per `history` endpoint, and `DemoClient` must pass the same contract tests. New endpoints mean new methods, so `DemoClient` would need branch, merge and conflict logic in the browser. Should demo mode support it, or hide the feature?

**Q8. Are branch and merge optimistic or do they wait?**
Section 6 makes edits optimistic and makes create and undo wait for `history`. It does not say which applies to branch and merge.

**Q9. Does an `Authorization` header on a new endpoint get 401?**
The section 5 error table says 401 for an `Authorization` header where none is accepted, but the check order names only `PATCH`. `PROGRESS.md` lists this as unresolved for `POST /requests` and undo. The new endpoints would inherit the same gap.

**Q10. What is "Part 5 is done when"?**
`SPEC.md` has no completion criteria, no coverage target and no user check for Part 5. Section 13 requires a senior review of each batch PR. Should the completion list copy the Part 4a pattern, and what coverage target applies?
