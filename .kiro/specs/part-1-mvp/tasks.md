# Tasks: Part 1 MVP

Derived from the approved `design.md` and `requirements.md`. Batches and task numbers are those of `SPEC.md` section 2. If this file and `SPEC.md` disagree, `SPEC.md` wins.

Notation:
- **Req** lists requirement criteria, for example R5.11 is Requirement 5, criterion 11.
- **Tests** lists the test spec IDs from `design.md` sections 3 and 4. Each test name starts with its ID.
- **Commits** gives the commit types and scopes in order.

## How to work each task

These steps come from `SPEC.md` sections 1 and 14 and apply to every task.

1. Write the failing tests listed for the task. Run them and confirm they fail for the expected reason.
2. Write the least code that makes them pass. Run only the affected tests while working.
3. Tick the task here only after its tests or verification pass. Update `PROGRESS.md` (15 lines at most). Commit and push to the batch branch.
4. When the batch is done, run the full unit suite of every package, then open one pull request into `main`. Stop.

These rules apply throughout: R1.7 (no `any`), R9 (service boundaries), R17 (state owners), R21 (accessibility) and R22.1-R22.5 (test locations, no fixed sleeps, test IDs, injected dependencies, folder layout).

## B1: Setup

Branch: `b1-setup`

- [x] 1.1 Set up npm workspaces, `.gitignore` and a `.env.example` in each package *(no test)*
  - Root `package.json` with workspaces `services/history` and `web`. `web` is added to the list inside the same `chore(web)` commit as the `web` setup in task 1.11.
  - `.gitignore`: `node_modules`, `.env` files, `services/history/data/`, `coverage`, `web/.next`, `web/out`.
  - `services/history/.env.example` with `WEB_ORIGIN` only, as a placeholder. `web/.env.example` is added in task 1.11.
  - Create `PROGRESS.md` in the repo root.
  - Verify: `npm install` at the root succeeds. `git check-ignore` confirms that `.env`, `web/.env` and `services/history/data/events.jsonl` are ignored. Each `.env.example` contains placeholders only.
  - Commits: `chore(repo)`
  - Req: R1.1, R1.2, R1.3, R1.4

- [x] 1.2 Set up TypeScript strict mode and Vitest for `history`, with one trivial test
  - `services/history/package.json` with scripts `dev` (`tsx --env-file=.env src/server.ts`), `test` and `typecheck` (`tsc --noEmit`). `tsconfig.json` with `strict: true`. `vitest.config.ts` with `@vitest/coverage-v8`.
  - Check the installed versions before using their APIs.
  - Commits: `chore(history)`
  - Tests: T-1.1
  - Req: R1.5, R1.6, R1.7

## B2: Event model and undo

Branch: `b2-event-model`. All code is in `services/history/src/domain/` and is pure.

- [x] 1.3 The reducer returns no requests for an empty log
  - Domain types copied from `SPEC.md` section 5. `reduce(events)` returns `Request[]`.
  - Commits: `test(history)`, `feat(history)`
  - Tests: T-1.2
  - Req: R2.1, R2.5

- [x] 1.4 The reducer applies `request.created`
  - Commits: `test(history)`, `feat(history)`
  - Tests: T-1.3, T-1.4
  - Req: R2.2

- [x] 1.5 The reducer applies `request.updated`, changing only the given fields
  - Commits: `test(history)`, `feat(history)`
  - Tests: T-1.5, T-1.6, T-1.100
  - Req: R2.3, R2.5

- [x] 1.6 `buildUndo` returns the values from before the target event, and the reducer applies the resulting `request.undone`
  - `buildUndo(events, requestId)` returns `{ target, changes }` or `null`, as in design 2.3.
  - Commits: `test(history)`, `feat(history)`
  - Tests: T-1.7, T-1.8, T-1.9, T-1.10, T-1.11, T-1.101, T-1.102
  - Req: R2.4, R3.1, R3.3, R3.5, R3.6

- [x] 1.7 `buildUndo` makes two undos in a row reverse the last two updates that have not been undone
  - Commits: `test(history)`, `feat(history)`
  - Tests: T-1.12, T-1.13, T-1.14, T-1.15
  - Req: R3.2, R3.4, R3.6

## B3: History API

Branch: `b3-history-api`

- [x] 1.8 Persist events to JSONL so that state is identical after a restart
  - `EventReader` and `EventWriter` interfaces, and `JsonlEventStore` in `repositories/`, with the truncated-line and corrupt-line rules from design 2.3.
  - The loader rejects a log where an event refers to a request that has no `request.created` event.
  - `TrackerService` in `services/`, with writes serialised through `runExclusive` and an injected clock and id generator.
  - `createApp` in `routes/`, with only the routes these tests need. Task 1.9 adds the rest.
  - Commits: `test(history)`, `feat(history)`
  - Tests: T-1.16, T-1.17, T-1.18, T-1.19, T-1.20, T-1.21, T-1.22, T-1.103, T-1.104, T-1.105, T-1.106, T-1.107
  - Req: R2.6, R2.7, R4.1-R4.8

- [x] 1.9 Build all Part 1 endpoints in `SPEC.md` section 5
  - Covers the routes, strict schemas (400), 404 and 409, `GET /requests` on an empty log, and the `PATCH` `Authorization` rejection.
  - Covers the `ApiError` error handler, and 404 `not_found` for unmatched routes and unsupported methods.
  - Adds `server.ts`, which listens on `127.0.0.1:3001`.
  - Commits: `test(history)`, `feat(history)`
  - Tests: T-1.23-T-1.44, T-1.95
  - Req: R3.7, R5.1-R5.11, R6.1, R6.2, R6.8, R7.2-R7.6

- [x] 1.10 Add validation, the actor allowlist, helmet, CORS and rate limiting, with a test for each rejection
  - Unknown fields, the 10 KB limit, the actor allowlist, CORS limited to `WEB_ORIGIN`, rate limiting injected through `createApp`, and helmet headers.
  - The full check order from design 2.3, 500 `internal_error`, and `loadConfig` refusing to start without `WEB_ORIGIN`.
  - Commits: `test(history)`, `feat(history)`
  - Tests: T-1.45-T-1.53, T-1.96
  - Req: R6.3-R6.7, R7.1, R7.7, R8.1-R8.7

## B4: List, create, edit

Branch: `b4-list-create-edit`

- [x] 1.11 List requests through `TrackerClient`, with responses validated by zod
  - First commit `chore(web)`: set up Next.js (App Router), TypeScript strict, Vitest with jsdom and React Testing Library, TanStack Query and Zustand. In this same commit, add `web` to the root workspaces and add `web/.env.example` with `NEXT_PUBLIC_HISTORY_URL` and `NEXT_PUBLIC_DEMO`. List any companion packages added (`@testing-library/user-event`, `@testing-library/jest-dom`) in the PR.
  - Add the `TrackerClient` interface with `listRequests` only, `TrackerError`, the zod schemas, `HttpClient`, the engine (list only), `fakeHistoryFetch` and the contract suite with its `listRequests` case.
  - `TrackerClient` grows one method per task, in step with the engine, the contract suite and the fake, so the type check passes at every green commit: `createRequest` in 1.12, `updateRequest` in 1.13, `listEvents` in 1.14 and `undo` in 1.15. A `test(web)` commit is expected to fail both the new test and the type check. No stubs or placeholder code are added to avoid this.
  - Add `useUiStore` with `selectedRequestId`, `useRequests`, `RequestList`, `PriorityBadge`, `StatusBadge`, `shared/ui/Badge`, and a single-page `app/` that composes the features.
  - Commits: `chore(web)`, `test(web)`, `feat(web)`
  - Tests: T-1.54-T-1.61, F-1.2, F-1.3, F-1.4
  - Req: R9.1-R9.3, R10.1-R10.4, R10.8-R10.12, R10.14, R11.1-R11.4, R17.1-R17.4

- [x] 1.12 Create form with validation and error states
  - Add `viewingAs` to `useUiStore`, defaulting to `Alice`, with no persistence. Task 1.16 adds the dropdown.
  - Add `createRequest` to `TrackerClient` and `HttpClient`, the engine's create operation, the contract cases for `createRequest`, `useCreateRequest`, `CreateRequestForm`, and `shared/ui/Input`, `Select` and `Button`.
  - Commits: `test(web)`, `feat(web)`
  - Tests: T-1.62-T-1.67, F-1.5, F-1.6, F-1.7
  - Req: R10.13, R12.1-R12.4, R16.1, R16.4

- [x] 1.13 Edit a request, with an optimistic update and rollback on failure, and Save disabled when nothing has changed
  - Add `updateRequest` to `TrackerClient` and `HttpClient`, the engine's update operation, the contract cases for `updateRequest`, `useUpdateRequest` (optimistic) and `EditRequestForm`.
  - Commits: `test(web)`, `feat(web)`
  - Tests: T-1.68-T-1.73, F-1.8, F-1.9, F-1.10
  - Req: R10.9, R13.1-R13.4

## B5: History and undo UI

Branch: `b5-history-undo-ui`

- [x] 1.14 History panel showing who changed what, and when
  - Add `listEvents` to `TrackerClient` and `HttpClient`, the engine's event listing, the contract cases for `listEvents`, `useEvents`, `formatChanges` and `HistoryPanel`.
  - Commits: `test(web)`, `feat(web)`
  - Tests: T-1.75-T-1.79, F-1.11
  - Req: R14.1-R14.4

- [x] 1.15 Undo button, disabled when there is nothing to undo
  - Add `undo` to `TrackerClient` and `HttpClient`, the engine's undo (the `web` copy of `buildUndo`), the contract cases for `undo`, `canUndo`, `useUndo` and `UndoButton`.
  - Add the keyboard-only test of create, edit and undo (T-1.74), now that all three exist.
  - Commits: `test(web)`, `feat(web)`
  - Tests: T-1.74, T-1.80-T-1.85, F-1.1, F-1.12, F-1.13, F-1.14, F-1.20
  - Req: R10.13, R15.1-R15.5, R21.3

- [x] 1.16 "Viewing as: Alice / Bob" dropdown that sets `actor`
  - Add `ViewingAsSelect`, bound to `useUiStore`.
  - Commits: `test(web)`, `feat(web)`
  - Tests: T-1.86, T-1.87, F-1.15, F-1.16
  - Req: R16.1-R16.4

## B6: Demo link

Branch: `b6-demo-link`

- [x] 1.17 Demo mode behind `NEXT_PUBLIC_DEMO=true`, with `DemoClient`, the banner and the demo data rules
  - Add `DemoClient` over the engine, with load validation, reset, `resetOnLoad`, `onSaveFailed`, and the rule that storage unavailable at load counts as a failed save.
  - Run the full contract suite against `DemoClient`. Add `createTrackerClient` and `DemoBanner` with the banner, reset and save-failure messages.
  - Commits: `test(web)`, `feat(web)`
  - Tests: T-1.88-T-1.94, T-1.97, T-1.98, T-1.99, F-1.17, F-1.18, F-1.19, F-1.24, F-1.25
  - Req: R10.5-R10.7, R18.1-R18.12

- [x] 1.18 Deploy demo mode to GitHub Pages as a static export *(no test)*
  - `next.config.ts`: `output: 'export'` for every build, and `basePath: '/request-tracker'` when `NEXT_PUBLIC_DEMO === 'true'`.
  - `.github/workflows/pages.yml` as in design 2.5.
  - Verify: `NEXT_PUBLIC_DEMO=true npm run build -w web` succeeds, and `web/out/index.html` references assets under `/request-tracker/`. After merge, the user sets the Pages source to "GitHub Actions" and the Actions run succeeds.
  - Commits: `chore(web)` for the config, `chore(repo)` for the workflow
  - Req: R19.1-R19.4, R21.6

- [x] 1.19 README with the demo link, how to run locally, what is built, what is planned and known limitations *(no test)*
  - Covers copying each `.env.example` to `.env`, no login and no TLS, demo mode giving no security guarantees, and no claim of WCAG compliance.
  - Describes only what exists and works.
  - Verify: follow the README from a fresh clone and start `history` and `web`.
  - Commits: `docs(repo)`
  - Req: R20.1-R20.4

## Part 1 completion

The agent ticks these only after they pass. The user checks are ticked only by the user (R23.6).

- [x] All tests pass, none skipped (R22.6)
- [x] Coverage reported per area against the targets: `history` domain 90%, `history` API 80%, `web` 70%. If an area is below target, list the important untested behavior and ask before writing more tests (R22.7)
  - Evidence: Part 1 senior review report, given by the user (the report is not in the repo). Statements: `history` reducer and undo 100%, `history` API 97-100%, `web` 93.5%.
- [x] `npm audit` run in each package and the results reported, with no automatic upgrades (R22.8)
  - Evidence: Part 1 senior review report, given by the user (the report is not in the repo). `npm audit` reported 0 vulnerabilities.
- [x] One senior review of all Part 1 code complete, as in `SPEC.md` section 13 (R23.1)
- [x] User check: create, edit and undo work on the live link (F-1.21, R23.2)
- [x] User check: data is still there after a refresh (R23.3)
- [x] User check: the link is usable on a phone, at 375 px width (F-1.22, R23.4)
- [x] User check: no errors in the browser console, if a computer is available (F-1.23, R23.5)
