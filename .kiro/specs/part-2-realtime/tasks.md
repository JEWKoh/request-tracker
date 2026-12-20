# Tasks: Part 2 Realtime

Derived from the approved `design.md` and `requirements.md`. Batches and task numbers are those of `SPEC.md` section 2. If this file and `SPEC.md` disagree, `SPEC.md` wins.

Notation:
- **Req** lists requirement criteria, for example R3.12 is Requirement 3, criterion 12.
- **Tests** lists the test spec IDs from `design.md` sections 3 and 4. Each test name starts with its ID.
- **Commits** gives the commit types and scopes in order.

## How to work each task

These steps come from `SPEC.md` sections 1 and 14 and apply to every task.

1. Write the failing tests listed for the task. Run them and confirm they fail for the expected reason.
2. Write the least code that makes them pass. Run only the affected tests while working.
3. Tick the task here only after its tests or verification pass. Update `PROGRESS.md` (15 lines at most). Commit and push to the batch branch.
4. When the batch is done, run the full unit suite of every package, then open one pull request into `main`. Stop.

These rules apply throughout: R1.9 (no `any`), R7 (service boundaries), R8.3 (no server data in Zustand or `useState`), R12.1-R12.4 (test locations, no fixed sleeps, test IDs, injected dependencies) and `SPEC.md` section 11 (accessibility).

## B7: Realtime service

Branch: `b7-realtime-service`. All code is in `services/realtime/`, except the root `package.json` change in task 2.1.

`server.ts` is added in task 2.4, after the token check (2.3) and the origin check (2.4) exist. Until then the service runs only inside tests, so no runnable `realtime` ever accepts an unchecked publish or connection.

- [x] 2.1 A published event reaches one client
  - Add `services/realtime` to the root workspaces. Add `package.json` with scripts `dev` (`tsx --env-file=.env src/server.ts`), `test` and `typecheck` (`tsc --noEmit`), `tsconfig.json` with `strict: true`, `vitest.config.ts` with `@vitest/coverage-v8`, and `.env.example` with `WEB_ORIGIN` and `HISTORY_TO_REALTIME_TOKEN` as placeholders. Install `ws`, `zod` and the dev dependencies in design 2.10. Check the installed versions before using their APIs.
  - Add `domain/eventSchema.ts`, `routes/apiError.ts`, `routes/readBody.ts`, `routes/createRealtimeServer.ts` and a first `services/Broadcaster.ts`, as in design 2.3. `createRealtimeServer` takes `{ webOrigin, token, logger, broadcaster? }` from the start.
  - Test publishes already send `Authorization: Bearer <token>` with the test's token, so they keep passing after task 2.3.
  - Verify (`chore` commits): `npm install` at the root succeeds. `npm run typecheck -w realtime` and `npm test -w realtime` pass. `.env.example` has placeholders only.
  - Commits: `chore(repo)` for the workspace entry, `chore(realtime)` for the package setup with T-2.1, then `test(realtime)`, `feat(realtime)`
  - Tests: T-2.1, T-2.2, T-2.3
  - Req: R1.1-R1.4, R1.6, R1.8, R1.9, R2.1, R2.4, R4.4, R7.1, R7.2

- [x] 2.2 The event reaches all connected clients, and one disconnected client does not break the others
  - `Broadcaster` holds a `Set` of open clients. Each send is wrapped in `try`/`catch` with an error callback. A client that fails, closes or errors is removed and terminated, and the loop continues. No storage and no replay.
  - Commits: `test(realtime)`, `feat(realtime)`
  - Tests: T-2.4, T-2.5, T-2.6, T-2.7, T-2.8
  - Req: R1.7, R2.2, R2.3, R2.5

- [x] 2.3 `/publish` rejects a missing or wrong service token with 401 and an invalid event with 400
  - Add `config/loadConfig.ts` requiring `HISTORY_TO_REALTIME_TOKEN`, and `config/logger.ts`. Add `routes/auth.ts`: exact `Bearer <token>` parsing, SHA-256 of both tokens, `crypto.timingSafeEqual`.
  - Check order: token (401) before the body is read, then body size (413), then content type, JSON and strict `Event` schema (400). No rate limit on `realtime` (design 2.3).
  - Unmatched routes and unsupported methods return 404 `not_found`. Unexpected errors return 500 `internal_error` with a generic message and are logged on the server only. Headers and bodies are never logged.
  - Commits: `test(realtime)`, `feat(realtime)`
  - Tests: T-2.9 to T-2.22
  - Req: R3.1-R3.5, R3.6 (token), R3.7-R3.12, R4.1-R4.3, R4.5, R4.6

- [x] 2.4 WebSocket connections from a disallowed origin are rejected
  - `loadConfig` also requires `WEB_ORIGIN`. On `upgrade`: a path other than `/ws` gets 404, an `Origin` that is missing or not exactly `WEB_ORIGIN` gets 403, and the socket is destroyed. `WebSocketServer` uses `noServer: true` and `maxPayload: 1024`. Client messages are ignored.
  - Add `server.ts`: `loadConfig(process.env)`, listen on `127.0.0.1:3002`, and on a config or `listen` error log the reason and exit with code 1.
  - Verify: `npm run dev -w realtime` listens on `127.0.0.1:3002`. Without `WEB_ORIGIN`, and without the token, it exits with code 1 and the message names the variable only. `curl -i -X POST http://127.0.0.1:3002/publish` returns 401.
  - Commits: `test(realtime)`, `feat(realtime)`
  - Tests: T-2.23 to T-2.29
  - Req: R1.5, R3.6 (`WEB_ORIGIN`), R5.1-R5.7

## B8: Live updates

Branch: `b8-live-updates`

- [x] 2.5 `history` publishes each event after it is persisted, and the write still succeeds when `realtime` is down
  - `loadConfig` requires `REALTIME_URL` (an `http:` or `https:` URL) and `HISTORY_TO_REALTIME_TOKEN`. Errors name the variable, never the value. No bypass flag.
  - Add `services/EventPublisher.ts` and `services/HttpEventPublisher.ts` as in design 2.4: not awaited, 2 second abort, warnings with the `seq` and the status or error name only, and never a rejection.
  - `TrackerService` takes the publisher and calls `publish` after `store.append` resolves, inside the write queue. `AppOptions.publisher` is required. `tests/support.ts` passes a recording publisher. `server.ts` passes an `HttpEventPublisher`.
  - `services/history/.env.example` adds `REALTIME_URL` and `HISTORY_TO_REALTIME_TOKEN` as placeholders.
  - README, as in design 2.9: `realtime` in the packages table, copying `services/realtime/.env.example`, the two new `history` variables, the same token in both `.env` files, `npm run dev -w realtime`, and saving still working without `realtime`.
  - The Part 1 `history` suite must still pass unchanged, apart from `tests/support.ts`.
  - Verify the README: follow it from a fresh clone. Copy the three `.env.example` files, set the token, and start `history`, `realtime` and `web`.
  - Commits: `test(history)`, `feat(history)`, then `docs(repo)` for the README
  - Tests: T-2.30 to T-2.40, F-2.7
  - Req: R6.1-R6.13, R7.3, R12.5

- [x] 2.6 `web` validates and applies incoming events, handling duplicates, gaps and out-of-order events
  - `web/.env.example` adds `NEXT_PUBLIC_REALTIME_URL` as a placeholder.
  - Add the `realtime` feature as in design 2.5: `LiveEventSource`, `WebSocketSource` (connect, messages and `onOpen` only; reconnect comes in 2.7), `createLiveEventSource`, `LiveEventSourceProvider`, `handleLiveMessage`, `applyEvent` and `useLiveEvents`.
  - Export `eventsQueryKey` from the history feature's `index.ts`. Wire the provider in `app/providers.tsx` and mount the hook once on the page.
  - Commits: `test(web)`, `feat(web)`
  - Tests: T-2.41 to T-2.54, F-2.1 to F-2.6
  - Req: R7.4-R7.6, R8.1-R8.7, R8.8 (WebSocket side), R8.9

- [x] 2.7 `web` refetches on reconnect
  - Add `lib/backoff.ts`: `cap = min(30 000, 1 000 * 2^attempt)` ms, delay `cap * (0.5 + random() * 0.5)`.
  - `WebSocketSource` reconnects after each close or failed attempt, resets the attempt count on `open`, and cancels its timer on unsubscribe. `useLiveEvents` refetches on every `onOpen`. The timer functions and `random` are injected.
  - Commits: `test(web)`, `feat(web)`
  - Tests: T-2.55 to T-2.60, F-2.8
  - Req: R9.1-R9.6

- [x] 2.8 `web` announces live updates to screen readers with `aria-live`
  - Add `components/LiveUpdates.tsx` with `<p role="status" aria-live="polite" className="visually-hidden">`, mounted once in the page header, and `lib/announcement.ts` with the messages in design 2.6. Only the `apply` outcome sets the text. Add `.visually-hidden` to `globals.css`.
  - Commits: `test(web)`, `feat(web)`
  - Tests: T-2.61, T-2.62, T-2.63, F-2.9, F-2.10
  - Req: R10.1-R10.5

- [x] 2.9 Tab sync in demo mode with `BroadcastChannel`, without tabs overwriting each other's saved data
  - Add `createDemoChannel`, created once in `Providers` and passed to both `createTrackerClient(channel)` and `createLiveEventSource(channel)`. Add `BroadcastChannelSource`, which feeds the same `handleLiveMessage` path as the WebSocket.
  - `DemoClient` syncs from `localStorage` at the start of every method, as in design 2.7, and posts `JSON.stringify(event)` on the channel only after a successful save.
  - README, as in design 2.9: move Part 2 from "Planned" to "What is built", describing only what exists and works.
  - Verify the README: Part 2 is listed under "What is built" and not under "Planned", and each statement matches behavior that exists.
  - Commits: `test(web)`, `feat(web)`, then `docs(repo)` for the README
  - Tests: T-2.64 to T-2.71, F-2.11, F-2.12
  - Req: R8.8 (`BroadcastChannel` side), R11.1-R11.8, R13.3

## Part 2 completion

The agent ticks these only after they pass. The user checks are ticked only by the user.

- [x] All tests pass, none skipped (R12.6)
- [x] `realtime` coverage reported against the 80% target, including bad tokens and duplicates. If it is below target, list the important untested behavior and ask before writing more tests (R12.7)
  - Evidence: Part 2 senior review report, given by the user (the report is not in the repo). Statements: `realtime` 88.1% (98.3% without `server.ts` and `logger.ts`), `history` domain 100%, `history` API 98.3%, `web` 93.8%.
- [x] `npm audit` run in each package and the results reported, with no automatic upgrades (R12.8)
  - Evidence: Part 2 senior review report, given by the user (the report is not in the repo). `npm audit` reported 0 vulnerabilities in `history`, `realtime` and `web`, with and without dev dependencies.
- [x] Senior review of the B7 and B8 pull requests complete, as in `SPEC.md` section 13 (R13.1)
  - Evidence: Part 2 senior review report, given by the user (the report is not in the repo). It covered `services/realtime` (B7) and PR #18 (B8).
- [x] User check: with `history`, `realtime` and `web` running, a change in one window appears in another without refreshing (F-2.13, R13.2)
  - Evidence (reported by the user): covered by the CI end-to-end test F-4.7, which passes in the `e2e` job. The user confirmed the green run.
- [x] User check: on the live demo link, two tabs show each other's changes and nothing is lost after a refresh (F-2.14)
