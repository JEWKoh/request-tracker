# Requirements: Part 2 Realtime

## Introduction

Part 2 makes changes appear live in other windows without a refresh. It covers batches B7-B8 and tasks 2.1-2.9 of `SPEC.md`.

Part 2 adds the `realtime` service, connects `history` to it, and makes `web` apply live events. In demo mode, open tabs sync through `BroadcastChannel` instead. The `workflow` service, the workflow token path on `PATCH`, the outbox, run status, the status bar, integration tests and Playwright tests belong to later parts and are not covered here.

`SPEC.md` is the master spec. If this document and `SPEC.md` disagree, `SPEC.md` wins and the conflict must be raised before building.

Each requirement lists its source: the `SPEC.md` tasks and sections it comes from. Where `SPEC.md` left a point open, the source also says "user decision", for the decisions made when these requirements were approved.

## Glossary

- **history:** the Node, TypeScript and Express service on port 3001. Source of truth for requests and their events.
- **realtime:** the Node, TypeScript and ws service on port 3002. Pushes published events to open browsers. Stores nothing.
- **web:** the Next.js (App Router) app on port 3000.
- **Event:** an immutable record of a change, as defined in `SPEC.md` section 5.
- **Publish:** `history` sending a persisted event to `POST /publish` on `realtime`.
- **Client:** a browser connected to `realtime` on `WS /ws`.
- **Service token:** a secret sent as `Authorization: Bearer <token>` on an internal call. Part 2 uses only `HISTORY_TO_REALTIME_TOKEN`.
- **Live event:** an event that reaches `web` through the WebSocket, or through `BroadcastChannel` in demo mode.
- **Applied seq:** the highest `seq` that the `web` cache reflects, starting from `lastSeq` returned by `GET /requests`.
- **Gap:** a live event whose `seq` is more than one above the applied seq.
- **Demo mode:** `web` built with `NEXT_PUBLIC_DEMO=true`.
- **ApiError:** the error body `{ error: { code, message } }` used by every non-2xx response.

## Requirements

### Requirement 1: realtime package setup

**User story:** As a developer, I want `realtime` set up as its own package, so that it can be built, started and tested on its own.

Source: task 2.1; sections 3, 4 (rule 7), 5 (Configuration), 7, 9, 10, 15.

#### Acceptance criteria

1. THE `realtime` service SHALL be a separate npm workspace package in `services/realtime/` with its own dependency manifest.
2. THE `realtime` package SHALL compile with TypeScript `strict: true`, run Vitest, and run in development with `tsx`.
3. THE `realtime` service SHALL use `ws` for WebSocket connections and zod for validation.
4. THE `realtime` package SHALL have its own `.env.example` with placeholders only, listing only `WEB_ORIGIN` and `HISTORY_TO_REALTIME_TOKEN`.
5. THE `realtime` service SHALL listen on port 3002 and SHALL bind to `127.0.0.1` by default.
6. WHEN `GET /health` is called, THE `realtime` service SHALL return 200 with only `{ "status": "ok" }`.
7. THE `realtime` service SHALL store nothing: no files, no database, and no record of past events.
8. THE `realtime` code SHALL be organised by layer, with only the layers it needs, as in `SPEC.md` section 10.
9. THE `realtime` code SHALL contain no use of `any`.

### Requirement 2: Event delivery

**User story:** As a user with several windows open, I want every change pushed to all of them, so that each window shows the latest state.

Source: tasks 2.1, 2.2; sections 3, 5 (realtime).

#### Acceptance criteria

1. WHEN a valid event is published, THE `realtime` service SHALL send it as JSON to every connected client.
2. WHEN a valid event is published and no client is connected, THE `realtime` service SHALL still return 202.
3. IF one client disconnects, or sending to one client fails, THEN THE `realtime` service SHALL still deliver the event to all other connected clients, and SHALL keep accepting publishes and connections.
4. THE `realtime` service SHALL send clients only published events, and no other data.
5. THE `realtime` service SHALL deliver on a best-effort basis, with no storage, replay or retry. `web` recovers missed events by refetching from `history` (Requirements 9 and 10).

### Requirement 3: Zero trust on the history to realtime link

**User story:** As the owner of `realtime`, I want only `history` to be able to publish, so that nobody else can push fake events to browsers.

Source: task 2.3; sections 4 (Who may call what, rules 1, 2, 5, 6, 7), 5 (realtime, Configuration), 17 (step 10); user decisions 1 and 2.

#### Acceptance criteria

1. THE `realtime` service SHALL accept `POST /publish` only with `Authorization: Bearer <token>` where the token equals `HISTORY_TO_REALTIME_TOKEN`.
2. IF the `Authorization` header is missing, malformed or holds a wrong token, THEN THE `realtime` service SHALL return 401 `unauthorized` and SHALL not deliver anything to clients.
3. IF the request carries any token other than `HISTORY_TO_REALTIME_TOKEN`, including a token for another link, THEN THE `realtime` service SHALL return 401 `unauthorized`.
4. THE `realtime` service SHALL compare tokens in constant time with `crypto.timingSafeEqual`.
5. THE `realtime` service SHALL grant nothing because of where a request comes from. Running on localhost or sending a given `Origin` header SHALL not replace the token check.
6. IF `HISTORY_TO_REALTIME_TOKEN` or `WEB_ORIGIN` is not configured, THEN THE `realtime` service SHALL refuse to start.
7. IF the token check cannot be performed, THEN THE `realtime` service SHALL reject the request.
8. THE `realtime` service SHALL have no dev bypass flag for the token check.
9. THE `realtime` service SHALL receive only `HISTORY_TO_REALTIME_TOKEN`, and no other service token.
10. THE `realtime` service SHALL never include a token in a log, a response or an error message.
11. THE `realtime` tests SHALL generate their own tokens, and SHALL cover a missing token, a wrong token and another link's token.
12. THE `realtime` service SHALL check `POST /publish` in this order: token (401), body size (413), body validation (400). The token SHALL be checked before the body is read, so a missing or wrong token returns 401 even when the body is invalid or too large. This order SHALL have a test.

### Requirement 4: Publish validation and errors

**User story:** As the owner of `realtime`, I want every published event validated on receipt, so that browsers only receive well-formed events even if `history` sends something wrong.

Source: task 2.3; sections 4 (rule 5), 5 (Data, error table, realtime), 7.

#### Acceptance criteria

1. THE `realtime` service SHALL validate every `POST /publish` body against the `Event` contract in `SPEC.md` section 5 with a strict zod schema, even though `history` has already validated it.
2. IF the body is malformed JSON, has unknown fields or wrong types, or is otherwise not a valid `Event`, THEN THE `realtime` service SHALL return 400 `invalid_request` and SHALL not deliver it to clients.
3. IF the body is larger than 10 KB, THEN THE `realtime` service SHALL return 413 `payload_too_large`.
4. WHEN a valid event is published with the correct token, THE `realtime` service SHALL return 202.
5. THE `realtime` service SHALL use the `ApiError` body for every non-2xx response, including errors raised before a route runs.
6. IF an unexpected error occurs, THEN THE `realtime` service SHALL return 500 `internal_error` with a generic message and no stack trace, file path or error text in the body, and SHALL log the real error on the server only.

### Requirement 5: Zero trust on the WebSocket

**User story:** As the owner of `realtime`, I want the WebSocket open only to the `web` origin and closed to input, so that browsers can listen but never act through it.

Source: task 2.4; sections 4 (Who may call what, rules 5, 6), 5 (realtime), 7.

#### Acceptance criteria

1. WHEN a WebSocket upgrade on `/ws` has an `Origin` header equal to `WEB_ORIGIN`, THE `realtime` service SHALL accept the connection.
2. IF a WebSocket upgrade has an `Origin` header other than `WEB_ORIGIN`, THEN THE `realtime` service SHALL reject the upgrade, and no connection SHALL be opened.
3. IF a WebSocket upgrade has no `Origin` header, THEN THE `realtime` service SHALL reject the upgrade, because the check cannot be performed.
4. THE `realtime` service SHALL treat `/ws` as receive only: it SHALL drop every message a client sends, and SHALL never process, store or forward it to other clients.
5. THE origin check SHALL be treated as a browser restriction only. It SHALL not grant a client any right beyond receiving published events.
6. THE `realtime` service SHALL never allow any origin other than `WEB_ORIGIN`, and SHALL never allow `*`.
7. THE `realtime` tests SHALL cover an allowed origin, a disallowed origin, a missing origin and a message sent by a client.

### Requirement 6: history publishes persisted events

**User story:** As a user, I want every saved change sent to other windows, and my save to work even when live updates are down.

Source: task 2.5; sections 3 (Microservice rules), 4 (rules 1, 2, 5, 6, 7), 5 (history, realtime, Configuration), 7; user decision 3.

#### Acceptance criteria

1. WHEN `history` appends an event to the event log, THE `history` service SHALL publish that event to `POST /publish` on `realtime`. This applies to `request.created`, `request.updated` and `request.undone`.
2. THE `history` service SHALL publish an event only after its append has completed, and SHALL never publish an event that was not persisted.
3. THE `history` service SHALL send `Authorization: Bearer <HISTORY_TO_REALTIME_TOKEN>` on every publish.
4. THE `history` service SHALL send `HISTORY_TO_REALTIME_TOKEN` only to `realtime`, at `REALTIME_URL`, and to no other service.
5. THE `history` service SHALL take the `realtime` address from `REALTIME_URL` in its config, and never from a request.
6. IF `realtime` is down, unreachable, slow, returns an error or returns anything other than 202, THEN THE `history` write SHALL still succeed, with the same status and body as when the publish succeeds.
7. THE `history` write response SHALL not wait for the publish to finish, so a `realtime` service that is down or slow never blocks saving.
8. A failed publish SHALL not change the event log and SHALL not affect later writes.
9. IF `REALTIME_URL` or `HISTORY_TO_REALTIME_TOKEN` is not configured, THEN THE `history` service SHALL refuse to start. There SHALL be no dev bypass flag.
10. THE `history` service SHALL never include the token in a log, a response or an error message.
11. THE `history` `.env.example` SHALL add `REALTIME_URL` and `HISTORY_TO_REALTIME_TOKEN`, with placeholders only.
12. THE README SHALL explain that `history` needs `REALTIME_URL` and `HISTORY_TO_REALTIME_TOKEN`, that the token must have the same value in `services/history/.env` and `services/realtime/.env`, and that saving still works when `realtime` is down.
13. THE Part 1 behavior of `history`, including the check order and the 401 for an `Authorization` header on `PATCH`, SHALL not change in Part 2.

### Requirement 7: Service boundaries

**User story:** As a developer, I want `realtime` kept separate from the other packages, so that each can change and fail on its own.

Source: sections 3 (Microservice rules), 4 (Who may call what), 5 (Configuration).

#### Acceptance criteria

1. THE `realtime` service SHALL not import code from `history` or `web`, and neither SHALL import from `realtime`. Each keeps its own copy of the `Event` type.
2. THE `realtime` service SHALL not read another service's files.
3. THE `history` service SHALL remain the only component that changes request state, except in demo mode.
4. THE `web` app SHALL connect to `realtime` directly at `NEXT_PUBLIC_REALTIME_URL`, with no Next.js API routes or server actions.
5. THE `web` app SHALL never call `POST /publish` and SHALL never hold a service token. No service token SHALL appear in any `NEXT_PUBLIC_` variable.
6. THE `web` `.env.example` SHALL add `NEXT_PUBLIC_REALTIME_URL`, with a placeholder only.

### Requirement 8: Apply live events in web

**User story:** As a user, I want changes made in another window to appear in mine, in the right order and only once.

Source: task 2.6; sections 4 (Rules between components in web), 6; user decision 6.

#### Acceptance criteria

1. THE `web` app SHALL receive live events through a WebSocket hook. UI components SHALL never open a WebSocket themselves.
2. THE `web` app SHALL validate every WebSocket message with zod against the `Event` contract at the point of entry, and SHALL discard any message that fails.
3. THE WebSocket hook SHALL update or invalidate the TanStack Query cache, and SHALL not copy server data into Zustand or `useState`.
4. IF a live event's `seq` is less than or equal to the applied seq, THEN THE `web` app SHALL ignore it as already applied.
5. WHEN a live event's `seq` is one more than the applied seq, THE `web` app SHALL apply it to the cache, so that the request list and the history panel show the change.
6. IF a live event creates a gap, THEN THE `web` app SHALL refetch from `history` instead of applying it.
7. WHEN an event arrives out of order, THE `web` app SHALL handle it by the rules in criteria 4-6, so that the cache never applies an event twice and never skips one.
8. THE zod check and the rules in criteria 4-6 SHALL run in one code path, shared by WebSocket messages and `BroadcastChannel` messages (Requirement 11).
9. THE rules in criteria 4-6 SHALL each have a test.

### Requirement 9: Refetch on reconnect

**User story:** As a user whose connection dropped, I want my window brought up to date when it reconnects, so that I do not miss changes made meanwhile.

Source: task 2.7; section 5 (realtime); user decision 4.

#### Acceptance criteria

1. WHEN the WebSocket connection to `realtime` is lost, or an attempt to connect fails, THE `web` app SHALL try to reconnect.
2. THE delay before each reconnect attempt SHALL grow exponentially, SHALL never exceed a maximum, and SHALL include a random part, so that many windows do not reconnect at the same moment. `design.md` sets the values.
3. WHEN a connection succeeds, THE delay SHALL start again from its first value.
4. WHEN the WebSocket connection is re-established, THE `web` app SHALL refetch from `history`, and SHALL set the applied seq from the refetched `lastSeq`.
5. THE reconnect delay SHALL be tested with a fake clock and an injected random source, with no fixed sleeps.
6. WHILE `realtime` is unavailable, THE `web` app SHALL keep working for reading and writing through `history`.

### Requirement 10: Announce live updates

**User story:** As a screen reader user, I want to hear when a live update changes the page, so that I know the content changed without my action.

Source: task 2.8; section 11; user decision 5.

#### Acceptance criteria

1. WHEN a live event is applied, THE `web` app SHALL announce it with a short text message through an `aria-live` region.
2. THE `aria-live` region SHALL be `polite`, and SHALL never be `assertive`.
3. THE `web` app SHALL announce only live events that are applied. It SHALL not announce an event ignored as a duplicate, an event that creates a gap, or a message that fails validation.
4. THE announcement SHALL be text and SHALL not rely on colour or visual change alone.
5. THE component tests for announcements SHALL query by role or label where possible.

### Requirement 11: Tab sync in demo mode

**User story:** As a visitor to the demo, I want a change in one tab to appear in my other open tabs, so that the demo behaves like the full system.

Source: task 2.9; sections 3, 4 (Rules between components in web, What this does not cover), 5 (Invalid demo data); user decision 6.

#### Acceptance criteria

1. WHILE in demo mode, THE `web` app SHALL use `BroadcastChannel` to send each change to other open tabs of the demo, and SHALL not open a WebSocket.
2. WHEN a change is made in one demo tab, THE other open demo tabs SHALL show it without a refresh.
3. THE `web` app SHALL handle every `BroadcastChannel` message through the same code path as WebSocket messages (Requirement 8): zod validation at the point of entry, discarding what fails, the duplicate rule and the gap rule.
4. WHEN a change is made in one demo tab, THE `DemoClient` SHALL not overwrite changes that another demo tab has already saved to `localStorage`. After changes in two tabs, the saved event log SHALL contain both.
5. THE saved demo event log SHALL keep `seq` contiguous when several tabs make changes.
6. THE `BroadcastChannel` code SHALL sit behind hooks or `DemoClient`, and UI components SHALL not use `BroadcastChannel` directly.
7. IF `BroadcastChannel` is unavailable, THEN THE demo SHALL keep working in a single tab.
8. Demo mode SHALL provide no security guarantees, as `SPEC.md` section 4 states.

### Requirement 12: Testing, coverage and code standards

**User story:** As a developer, I want Part 2 behavior proven by tests, so that live updates and the new trust boundaries can be relied on.

Source: sections 7, 8, 9, 12, 14.

#### Acceptance criteria

1. THE `realtime` tests SHALL live in `services/realtime/tests/`, and `web` component tests SHALL sit next to the component.
2. THE tests SHALL use no fixed sleeps, and SHALL wait for a condition or use a fake clock.
3. THE test names SHALL start with the ID of the test spec they implement in `design.md`, for example `T-2.1`.
4. THE `realtime` business logic SHALL depend on interfaces, with its dependencies injected.
5. THE `history` publish SHALL be tested with an injected client: when the publish succeeds, when `realtime` is down, and when the publish never finishes.
6. WHEN Part 2 is complete, all tests SHALL pass with none skipped.
7. WHEN Part 2 is complete, `realtime` coverage SHALL be reported against the 80% target, including bad tokens and duplicates. Coverage is a target and not a gate.
8. WHEN Part 2 is complete, `npm audit` SHALL be run for each package and the results reported, without auto-upgrading packages.

### Requirement 13: Part 2 completion

**User story:** As the project owner, I want clear done criteria, so that I know when live updates are finished.

Source: section 2 (Part 2 is done when), sections 13, 14 (Honesty); user decision on the README.

#### Acceptance criteria

1. THE B7 and B8 pull requests SHALL each get a senior review as described in `SPEC.md` section 13.
2. Part 2 SHALL be done WHEN a change in one window appears in another without refreshing.
3. WHEN task 2.9 is done, THE README SHALL move Part 2 from "Planned" to "What is built", and SHALL describe only what exists and works.
