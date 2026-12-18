# Requirements: Part 1 MVP

## Introduction

Part 1 delivers a usable request tracker with create, edit, change history and undo, plus a public demo link that runs entirely in the browser. It covers batches B1-B6 and tasks 1.1-1.19 of `SPEC.md`.

Part 1 involves only the `history` service and the `web` app. Nothing in Part 1 depends on `realtime` or `workflow`. Service tokens, the workflow token path on `PATCH`, the outbox, live updates, run status and Playwright tests belong to later parts and are not covered here.

`SPEC.md` is the master spec. If this document and `SPEC.md` disagree, `SPEC.md` wins and the conflict must be raised before building.

Each requirement lists its source: the `SPEC.md` tasks and sections it comes from.

## Glossary

- **history:** the Node, TypeScript and Express service on port 3001. Source of truth for requests and their events.
- **web:** the Next.js (App Router) app on port 3000.
- **Request:** a tracked item with `id`, `title`, `priority`, `status` and `assignee`, as defined in `SPEC.md` section 5.
- **Event:** an immutable record of a change, with `id`, `seq`, `requestId`, `type`, `actor`, `at`, `changes` and, for undo events, `undoes`.
- **Event log:** the append-only JSONL file where `history` stores events.
- **Reducer:** the pure function that derives current requests from the event log.
- **buildUndo:** the pure domain function that chooses which event an undo reverses and the values to restore.
- **Actor:** who made a change. A browser may send only `Alice` or `Bob`.
- **viewingAs:** the actor currently selected in `web`, held in Zustand.
- **TrackerClient:** the interface `web` components use to read and write tracker data.
- **HTTP client:** the `TrackerClient` implementation that calls `history`.
- **DemoClient:** the `TrackerClient` implementation that simulates `history` in the browser using `localStorage`.
- **Demo mode:** `web` built with `NEXT_PUBLIC_DEMO=true`.
- **ApiError:** the error body `{ error: { code, message } }` used by every non-2xx response.

## Requirements

### Requirement 1: Repository setup

**User story:** As a developer, I want a working monorepo with strict TypeScript and a test runner, so that every later task can be built test-first.

Source: tasks 1.1, 1.2; sections 3, 5 (Configuration), 9, 10, 15.

#### Acceptance criteria

1. THE repository SHALL use npm workspaces, with `web` and each service as a separate package with its own dependency manifest.
2. THE repository SHALL have a `.gitignore` that excludes `.env` files and `services/history/data/`.
3. THE repository SHALL have a `.env.example` in each package and none in the repo root.
4. THE `.env.example` files SHALL contain placeholders only and SHALL list only the variables that Part 1 uses.
5. THE `history` package SHALL compile with TypeScript `strict: true` and SHALL run Vitest with at least one passing test.
6. THE `history` package SHALL run in development with `tsx`.
7. THE codebase SHALL contain no use of `any`.

### Requirement 2: Event model and reducer

**User story:** As a developer, I want current request state derived from the event log by a pure reducer, so that state can always be rebuilt from history.

Source: tasks 1.3, 1.4, 1.5; sections 5 (Data, history), 6.

#### Acceptance criteria

1. WHEN the event log is empty, THE reducer SHALL return no requests.
2. WHEN the reducer applies a `request.created` event, THE reducer SHALL add a request whose `id` is the event's `requestId` and whose fields are the event's `changes`.
3. WHEN the reducer applies a `request.updated` event, THE reducer SHALL change only the fields present in the event's `changes`.
4. WHEN the reducer applies a `request.undone` event, THE reducer SHALL apply the event's `changes` in the same way as an update.
5. THE reducer SHALL be a pure function with no I/O, clock or random input.
6. WHEN `history` creates an event, THE `history` service SHALL set `id` to a new UUID, `at` to the current time in ISO 8601 UTC, and `seq` to one more than the previous event's `seq`, starting at 1 and global across all requests.
7. THE `history` service SHALL never delete or edit a stored event.

### Requirement 3: Undo logic

**User story:** As a user, I want to undo the latest change to a request, so that I can reverse a mistake whoever made it.

Source: tasks 1.6, 1.7; sections 2 (B2), 5 (history).

#### Acceptance criteria

1. THE `buildUndo(events, requestId)` function SHALL be pure and SHALL return either a target event with the values to restore, or "nothing to undo".
2. THE `buildUndo` function SHALL target the most recent `request.updated` event for that request that has not already been undone, regardless of which actor made it.
3. THE values to restore SHALL be the values the target event's fields had immediately before the target event.
4. WHEN two undos are made in a row on a request, THE system SHALL reverse the last two updates that had not been undone, most recent first.
5. THE `buildUndo` function SHALL never target a `request.created` or `request.undone` event.
6. IF a request has no `request.updated` event left that has not been undone, THEN `buildUndo` SHALL return "nothing to undo".
7. WHEN an undo is made, THE `history` service SHALL append a `request.undone` event whose `changes` are the restored values and whose `undoes` is the target event's `id`.

### Requirement 4: Persistence

**User story:** As a user, I want my requests and their history kept when the service restarts, so that no work is lost.

Source: task 1.8; sections 3, 5 (history, Configuration).

#### Acceptance criteria

1. THE `history` service SHALL store events by appending one JSON object per line to the event log.
2. THE `history` service SHALL perform writes one at a time, so that no two writes interleave or share a `seq`.
3. THE `history` service SHALL send a success response only after the event has been appended.
4. WHEN `history` restarts cleanly, THE requests and events it returns SHALL be identical to those before the restart.
5. IF the last line of the event log is truncated, THEN THE `history` service SHALL remove that line, log the number of bytes removed, and start.
6. IF any line other than the last is corrupt, THEN THE `history` service SHALL refuse to start.
7. THE event log path SHALL be passed to the `history` app factory and SHALL default to `services/history/data/events.jsonl`.
8. THE `history` service SHALL reject invalid input before anything is written to the event log.

### Requirement 5: History API endpoints

**User story:** As the `web` app, I want a REST API for requests, events and undo, so that users can create, edit, review and undo changes.

Source: task 1.9; section 5 (history).

#### Acceptance criteria

1. WHEN `GET /health` is called, THE `history` service SHALL return 200 with only `{ "status": "ok" }`.
2. WHEN `GET /requests` is called, THE `history` service SHALL return 200 with `{ requests, lastSeq }`, where `requests` is ordered by creation `seq`, ascending.
3. WHEN `POST /requests` is called with a valid `{ title, priority?, actor }`, THE `history` service SHALL return 201 with a `request.created` event whose `changes` contain all four fields: `title`, `priority`, `status` and `assignee`.
4. WHEN a request is created, THE `history` service SHALL default `priority` to `normal`, `status` to `open` and `assignee` to `null`.
5. WHEN `PATCH /requests/:id` is called with a valid `{ actor, changes }`, THE `history` service SHALL return 200 with a `request.updated` event.
6. WHEN `GET /requests/:id/events` is called for a known id, THE `history` service SHALL return 200 with that request's events in `seq` order.
7. WHEN `POST /requests/:id/undo` is called with a valid `{ actor }` and there is an update to undo, THE `history` service SHALL return 200 with the `request.undone` event.
8. IF `POST /requests/:id/undo` is called and there is nothing to undo, THEN THE `history` service SHALL return 409 `nothing_to_undo`.
9. IF `:id` is a valid UUID but no request has that id, THEN THE `history` service SHALL return 404 `not_found` on `PATCH /requests/:id`, `GET /requests/:id/events` and `POST /requests/:id/undo`.
10. IF a `PATCH /requests/:id` request has an `Authorization` header, THEN THE `history` service SHALL return 401 `unauthorized`.
11. WHEN `GET /requests` is called on an empty log, THE `history` service SHALL return 200 with `{ requests: [], lastSeq: 0 }`. This case SHALL have a test.

### Requirement 6: Error responses

**User story:** As a client developer, I want consistent error responses, so that `web` can handle every failure the same way.

Source: tasks 1.9, 1.10; sections 5 (error table), 7.

#### Acceptance criteria

1. THE `history` service SHALL use the `ApiError` body for every non-2xx response, including errors raised before a route runs.
2. IF a body is malformed JSON, has unknown fields or wrong types, has empty or no-op `changes`, or the `:id` is not a UUID, THEN THE `history` service SHALL return 400 `invalid_request`.
3. IF a body is larger than 10 KB, THEN THE `history` service SHALL return 413 `payload_too_large`.
4. IF a client exceeds the write rate limit, THEN THE `history` service SHALL return 429 `rate_limited`.
5. THE `history` service SHALL check in this order: rate limit (429), `Authorization` header on `PATCH` (401), body size (413), body validation (400), lookup (404), state check (409). The 401 SHALL be checked before the body is read. This order SHALL have a test.
6. THE `history` service SHALL not include stack traces, file paths or secrets in any response, and SHALL not log secrets.
7. IF an unexpected error occurs, THEN THE `history` service SHALL return 500 `internal_error` with a generic message and no stack trace, file path or error text in the body, and SHALL log the real error on the server only. This case SHALL have a test.
8. IF a request matches no route, or uses a method a route does not support, THEN THE `history` service SHALL return 404 `not_found` as an `ApiError`, with a message that does not repeat the requested path. This case SHALL have a test.

### Requirement 7: Input validation and edit rules

**User story:** As the owner of the data, I want every write validated on the server, so that the event log only ever holds valid data.

Source: tasks 1.9, 1.10; sections 4, 5 (Data, history), 7.

#### Acceptance criteria

1. THE `history` service SHALL validate every request body with strict zod schemas.
2. THE `history` service SHALL accept a `title` of 1-200 characters after trimming and SHALL store it trimmed.
3. THE `history` service SHALL accept `priority` only as `low`, `normal` or `high`, and `status` only as `open`, `in_progress` or `done`.
4. THE `history` service SHALL accept `assignee` only as `null` or a string of 1-50 characters after trimming, with no allowlist, and SHALL store it trimmed.
5. THE `history` service SHALL accept in `PATCH` `changes` any of `title`, `priority`, `status` and `assignee`, and no other field.
6. IF every field in `changes` equals its current value, THEN THE `history` service SHALL reject the edit as a no-op with 400 `invalid_request`.
7. THE `history` service SHALL accept `actor` only as `Alice` or `Bob` from a browser, and SHALL reject `workflow` or any other value with 400 `invalid_request`.

### Requirement 8: Service security

**User story:** As the owner of the service, I want `history` to protect itself without trusting its callers, so that a browser cannot misuse it.

Source: task 1.10; sections 4, 7.

#### Acceptance criteria

1. THE `history` service SHALL set security headers with helmet.
2. THE `history` service SHALL allow CORS only from `WEB_ORIGIN` and SHALL never allow `*`.
3. THE `history` service SHALL limit writes (`POST` and `PATCH`) to 60 per minute per IP, with the limit passed to the app factory.
4. THE `history` service SHALL bind to `127.0.0.1` by default.
5. THE `history` service SHALL never build file paths or shell commands from user input and SHALL not use `eval`.
6. IF `WEB_ORIGIN` is not set, THEN THE `history` service SHALL refuse to start.
7. THE `history` service in Part 1 SHALL require no service tokens.

### Requirement 9: Service boundaries

**User story:** As a developer, I want `history` and `web` kept fully separate, so that each can be built, tested and run on its own.

Source: sections 2 (Part 1), 3, 4.

#### Acceptance criteria

1. THE `web` app SHALL not import code from any service, and `history` SHALL not import code from `web`. Each keeps its own copy of the types it needs.
2. THE `web` app SHALL call `history` directly over HTTP at `NEXT_PUBLIC_HISTORY_URL`, with no Next.js API routes or server actions.
3. THE `history` service SHALL be the only component that changes request state, except in demo mode.
4. THE `history` package and the `web` package SHALL each be startable and testable on their own.
5. Nothing in Part 1 SHALL depend on `realtime` or `workflow`.

### Requirement 10: TrackerClient and data entry points in web

**User story:** As a developer, I want all tracker data to enter `web` through one validated interface, so that components stay simple and untrusted data is caught at the boundary.

Source: tasks 1.11, 1.17; sections 4 (web rules), 5 (TrackerClient, Invalid responses), 6, 9.

#### Acceptance criteria

1. THE `TrackerClient` interface SHALL have the methods `listRequests`, `createRequest`, `updateRequest`, `listEvents` and `undo`, one for each `history` endpoint.
2. THE `web` UI components SHALL get data only through hooks and `TrackerClient`, and SHALL never call `fetch` or open a WebSocket themselves.
3. THE HTTP client SHALL validate every response from `history` with zod and SHALL discard data that fails validation.
4. THE `web` app SHALL hold server state in TanStack Query.
5. THE HTTP client and `DemoClient` SHALL pass one shared contract test suite that takes a client factory.
6. THE HTTP client SHALL run the contract suite against an injected fake `fetch` that returns the `history` responses defined in `SPEC.md` section 5.
7. THE `DemoClient` SHALL run the contract suite against jsdom's `localStorage`.
8. THE `web` features SHALL import another feature only through its `index.ts`.
9. IF a response from `history` fails zod validation, THEN THE `web` app SHALL treat it as a failed call, showing the same error state and rolling back an optimistic edit.
10. THE error message shown for a response that fails validation SHALL be generic.
11. THE `web` app SHALL log validation details only when `NODE_ENV === 'development'`, which `next dev` sets.
12. THE production builds of `web`, including the GitHub Pages demo, SHALL never log response bodies or zod issues.
13. IF a create or undo response fails validation, THEN THE `web` app SHALL refetch the request list after showing the error.
14. THE tests for criteria 9-13 SHALL assert the generic error message and the rollback, not console output.

### Requirement 11: List requests

**User story:** As a user, I want to see all requests, so that I know what is being tracked.

Source: task 1.11; sections 6, 10, 11.

#### Acceptance criteria

1. WHEN `web` loads, THE `web` app SHALL show all requests in the order returned by `TrackerClient`.
2. THE `web` app SHALL show each request's title, priority, status and assignee, with priority and status always shown as text.
3. THE `web` app SHALL be a single page, with the selected request held in Zustand and no dynamic routes.
4. IF loading the requests fails, THEN THE `web` app SHALL show an error state.

### Requirement 12: Create a request

**User story:** As a user, I want to create a request with a title and priority, so that new work gets tracked.

Source: task 1.12; sections 2 (B4), 5, 6.

#### Acceptance criteria

1. THE create form SHALL have a title input and a priority select defaulting to `normal`.
2. IF the trimmed title is empty or longer than 200 characters, THEN THE create form SHALL show a validation error linked to the title input and SHALL not submit.
3. WHEN a valid create form is submitted, THE `web` app SHALL send `actor` from `viewingAs` and SHALL wait for the response from `history` before showing the new request.
4. IF `history` rejects the create, or the call fails, THEN THE `web` app SHALL show an error.

### Requirement 13: Edit a request

**User story:** As a user, I want to edit a request's title, priority, status and assignee, and see the change straight away, so that editing feels fast.

Source: task 1.13; sections 2 (B4), 5, 6.

#### Acceptance criteria

1. THE edit form SHALL allow changing `title`, `priority`, `status` and `assignee`.
2. WHILE no field in the edit form differs from the request's current value, THE Save button SHALL be disabled.
3. WHEN an edit is saved, THE `web` app SHALL send `actor` from `viewingAs` and SHALL update the UI immediately, before `history` responds.
4. IF `history` rejects the edit, or the call fails, THEN THE `web` app SHALL roll the UI back to the previous values and show an error.

### Requirement 14: History panel

**User story:** As a user, I want to see who changed a request, what they changed and when, so that I can understand its history.

Source: task 1.14; section 5.

#### Acceptance criteria

1. WHEN a request is selected, THE history panel SHALL show that request's events in `seq` order.
2. THE history panel SHALL show, for each event, its actor, its time and the new values in its `changes`.
3. THE history panel SHALL render all user text as text and SHALL not use `dangerouslySetInnerHTML`.
4. IF loading events fails, THEN THE history panel SHALL show an error state.

### Requirement 15: Undo button

**User story:** As a user, I want an Undo button for the selected request, so that I can reverse its latest change.

Source: task 1.15; sections 4 (web rules), 6.

#### Acceptance criteria

1. WHILE the selected request has no `request.updated` event that has not been undone, THE Undo button SHALL be disabled.
2. WHEN the Undo button is pressed, THE `web` app SHALL send `actor` from `viewingAs` and SHALL wait for the response from `history` before updating the UI.
3. WHEN an undo succeeds, THE `web` app SHALL show the restored values in the request list and the new event in the history panel.
4. IF `history` rejects the undo, including with 409, or the call fails, THEN THE `web` app SHALL show an error.
5. THE disabled state SHALL be a convenience only. `history` enforces the rule.

### Requirement 16: Viewing as

**User story:** As a user, I want to choose whether I act as Alice or Bob, so that changes are recorded under the right name.

Source: tasks 1.12, 1.13, 1.16; section 2 (B4).

#### Acceptance criteria

1. THE `web` app SHALL hold `viewingAs` in Zustand, with a default of `Alice`.
2. THE "Viewing as" dropdown SHALL offer only `Alice` and `Bob` and SHALL set `viewingAs`.
3. WHEN the page is refreshed, THE `web` app SHALL reset `viewingAs` to `Alice`.
4. THE create, edit and undo actions SHALL send `actor` from `viewingAs`.

### Requirement 17: State management in web

**User story:** As a developer, I want every piece of state to have one owner, so that the UI never shows stale or conflicting data.

Source: section 6.

#### Acceptance criteria

1. THE `web` app SHALL hold server data only in TanStack Query, and SHALL not copy it into Zustand or `useState`, except for a form draft.
2. THE `web` app SHALL not store values that can be computed from other state.
3. THE `web` app SHALL hold shared UI state (selected request, `viewingAs`) in Zustand and local UI state in `useState`.
4. THE rules in criteria 1 and 2 SHALL be checked in code review. The others SHALL each have a test.

### Requirement 18: Demo mode

**User story:** As someone without the services running, I want a demo that works entirely in my browser, so that I can try the tracker from a public link.

Source: task 1.17; sections 3, 4, 5 (Invalid demo data), 9.

#### Acceptance criteria

1. WHERE `NEXT_PUBLIC_DEMO=true`, THE `web` app SHALL use `DemoClient` instead of the HTTP client.
2. WHERE demo mode is on, THE `web` app SHALL show the banner "Demo mode: services are simulated in your browser".
3. THE `DemoClient` SHALL implement `TrackerClient` using `localStorage` and SHALL pass the same contract tests as the HTTP client.
4. THE `DemoClient` SHALL simulate the `history` behavior defined for Part 1, including defaults, validation, error codes, ordering and undo.
5. WHEN the page is refreshed in demo mode, THE `web` app SHALL show the same requests and events as before the refresh.
6. THE `DemoClient` SHALL validate data read from `localStorage` with zod and SHALL discard data that fails validation.
7. Demo mode SHALL be the only place where `web` simulates service logic.
8. IF data read from `localStorage` fails validation, including a `seq` sequence that is not contiguous, THEN THE `DemoClient` SHALL clear all of the demo's keys, start empty and show "Saved demo data was invalid and has been reset".
9. IF `localStorage` is unavailable when the page loads, THEN THE `DemoClient` SHALL start empty.
10. THE reset in criterion 8 SHALL have a test.
11. IF saving to `localStorage` fails, including every change made while storage is unavailable from the start, THEN THE `DemoClient` SHALL keep the change in memory, and THE `web` app SHALL show the notice "Changes can't be saved in this browser and will be lost on refresh." once per session, on the first failed save and not on each action.
12. THE notice in criterion 11 SHALL have a test, including a test that, with storage unavailable from the start, the first change shows the notice once and works in memory.

### Requirement 19: Static export and public demo

**User story:** As the project owner, I want the demo published to GitHub Pages, so that anyone can open it from a link.

Source: task 1.18; section 2 (B6).

#### Acceptance criteria

1. THE `web` app SHALL build as a Next.js static export (`output: 'export'`) in every build.
2. WHERE `NEXT_PUBLIC_DEMO=true`, THE `web` build SHALL set `basePath` to the repo name.
3. WHEN a commit is pushed to `main`, a GitHub Actions workflow SHALL build `web` in demo mode and deploy it to GitHub Pages.
4. THE user SHALL set the Pages source to "GitHub Actions" in repo settings. This step is not automated.

### Requirement 20: README

**User story:** As a visitor to the repo, I want a README that explains what exists and how to run it, so that I can try it or contribute.

Source: task 1.19; sections 4, 5 (Configuration), 11, 14.

#### Acceptance criteria

1. THE README SHALL include the demo link, how to run locally (including copying each package's `.env.example` to `.env`), what is built, what is planned and known limitations.
2. THE README SHALL state that there is no user login and no TLS, that both are required before any real deployment, and that demo mode provides no security guarantees.
3. THE README SHALL not claim WCAG compliance.
4. THE README SHALL describe only what exists and works at the time it is written.

### Requirement 21: Accessibility

**User story:** As a user with a disability, I want the tracker to work with a keyboard and a screen reader, so that I can use it like anyone else.

Source: section 11; MVP done criteria.

#### Acceptance criteria

1. THE `web` app SHALL use semantic HTML, with `<button>` for actions and `<a>` for navigation, and no clickable `<div>`.
2. THE `web` app SHALL give every input a label and SHALL link each error message to its input.
3. THE `web` app SHALL make every action work with the keyboard alone, with a visible focus state.
4. THE `web` app SHALL never convey meaning by colour alone.
5. THE `web` app SHALL meet a contrast ratio of at least 4.5:1 for normal text and 3:1 for large text.
6. THE `web` app SHALL be usable at 375 px width, without a separate mobile layout.
7. THE component tests SHALL query by role or label where possible.

### Requirement 22: Testing, coverage and code standards

**User story:** As a developer, I want behavior proven by tests and code kept to the agreed standards, so that Part 1 can be trusted and extended.

Source: sections 8, 9, 10, 12; MVP done criteria.

#### Acceptance criteria

1. THE `history` unit and API tests SHALL live in `services/history/tests/`, and `web` component tests SHALL sit next to the component.
2. THE tests SHALL use no fixed sleeps, and SHALL wait for a condition or use a fake clock.
3. THE test names SHALL start with the ID of the test spec they implement in `design.md`, for example `T-1.1`.
4. THE `history` business logic SHALL depend on interfaces, with storage and the clock injected.
5. THE `history` code SHALL be organised by layer (`routes/`, `services/`, `repositories/`, `domain/`, `config/`), and `web` code by feature, as in `SPEC.md` section 10.
6. WHEN Part 1 is complete, all tests SHALL pass with none skipped.
7. WHEN Part 1 is complete, coverage SHALL be reported per area against these targets: `services/history/src/domain/` 90%, the `history` API (`routes/`, `services/`, `repositories/`) 80%, and `web` 70%. Coverage is a target and not a gate.
8. WHEN Part 1 is complete, `npm audit` SHALL be run for each package and the results reported, without auto-upgrading packages.

### Requirement 23: Part 1 completion

**User story:** As the project owner, I want clear done criteria, so that I know when the MVP is finished.

Source: section 2 (MVP is done when), section 13.

#### Acceptance criteria

1. WHEN all tasks 1.1-1.19 are complete, one senior review of all Part 1 code SHALL be carried out as described in `SPEC.md` section 13.
2. THE user SHALL confirm that create, edit and undo work on the live link.
3. THE user SHALL confirm that data is still there after a refresh.
4. THE user SHALL confirm that the link is usable on a phone.
5. THE user SHALL confirm that there are no errors in the browser console, if a computer is available.
6. Only the user SHALL tick the user checks in criteria 2-5.
