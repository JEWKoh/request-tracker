# Tasks: Part 4 Hardening

Derived from the approved `design.md` and `requirements.md`. Batches and task numbers are those of `SPEC.md` section 2. The hardening items H1-H5 keep the labels from design 2.21 and sit in the batch where they are built. If this file and `SPEC.md` disagree, `SPEC.md` wins.

Notation:
- **Req** lists requirement criteria, for example R7.9 is Requirement 7, criterion 9.
- **Tests** lists the test spec IDs from `design.md` sections 3 and 4. Each ID is in exactly one task. Each test name starts with its ID, and in Python follows `test_`, for example `test_T_4_4_...`.
- An F row is covered by the tests of the same task. F-4.6 to F-4.11 are themselves the end-to-end tests. F-4.1 and F-4.14 are covered by the task's Verify step.
- **Commits** gives the commit types and scopes in order.

## Before B12

- The `SPEC.md` pull request #27 (the `--data-dir` start argument in section 5) is merged into `main`. B12 does not start until it is.

## How to work each task

These steps come from `SPEC.md` sections 1 and 14 and apply to every task.

1. Write the failing tests listed for the task. Run them and confirm they fail for the expected reason. Where a task tests behavior that already exists, the tests are expected to pass at once, and the task says so.
2. Write the least code that makes them pass. Run only the affected tests while working.
3. Tick the task here only after its tests or verification pass. Update `PROGRESS.md` (25 lines at most while it holds the Part 4 list). Commit and push to the batch branch. Push only when the latest commit is green.
4. When the batch is done, run the full unit suite of every package, including `.venv/bin/pytest` in `services/workflow`, and `npm run test:integration -w tests`. Then open one pull request into `main`. Stop.

These rules apply throughout: R2.2-R2.6 (tests use real processes, generated tokens and temp data, and stop what they start), R8.7 (no fixed sleeps), R8.9 (an end-to-end test counts as passing only with a link to a passing GitHub Actions run), R20.5-R20.7 (strict TypeScript with no `any`, only the packages in design 2.18, committed lockfiles), and `SPEC.md` section 11 (accessibility).

## B12: Integration

Branch: `b12-integration`. Order: 4.1, 4.2, H1, 4.3, 4.4, 4.5, 4.6, H2, H3, H4.

- [x] 4.1 `npm run dev` starts all four processes *(no test)*
  - Root `package.json`: add `concurrently` as a dev dependency (check the version on npm first) and the `dev` and `dev:workflow` scripts in design 2.3. `dev:workflow` prints the one setup line and exits 1 when `services/workflow/.venv` is missing.
  - No flag for stopping the others when one exits.
  - Verify: the 4.1 row of design 2.20, including the missing `.venv` line (F-4.1).
  - Commits: `chore(repo)`
  - Tests: F-4.1
  - Req: R1.1-R1.5

- [x] 4.2 An event created in `history` arrives on the WebSocket
  - `chore(integration)`: the `tests` workspace in design 2.2: `package.json` (name `tests`, scripts `test:integration`, `build:e2e`, `test:e2e`, `typecheck`, no `test`), `tsconfig.json` (strict), `vitest.config.ts` (design 2.6), and dev dependencies `vitest`, `ws`, `@types/ws`, `typescript`, `@types/node`. Root `workspaces` adds `tests`. Check that `npm test --workspaces --if-present` still skips it.
  - `history`: `config/parseArgs.ts` and `server.ts` passing `dataFile` and `deliveredFile` to `createApp`, as in design 2.4. Command-line argument only, defaults unchanged.
  - `workflow`: `config/args.py` and `__main__.py` passing `db_path` to `create_app`, as in design 2.4.
  - `tests/support/system.ts` and `tests/support/waitFor.ts` as in design 2.5, including `assertPortFree`.
  - `tests/integration/live.test.ts` as in design 2.6. It tests behavior built in Part 2, so T-4.6 is expected to pass at once.
  - Commits: `chore(integration)`, `test(history)`, `feat(history)`, `test(workflow)`, `feat(workflow)`, `test(integration)`
  - Tests: T-4.1, T-4.2, T-4.3, T-4.4, T-4.5, T-4.6
  - Req: R2.1-R2.7, R3.1, R3.2

- [x] H1 Services fail visibly when the port is taken
  - `tests/integration/startup.test.ts` as in design 2.7. T-4.15 and T-4.17 fail first. T-4.16 protects existing behavior and is expected to pass at once.
  - `history` `server.ts`: the `app.listen` callback calls `fail(error)` when it gets an error, and logs "listening" only when it does not.
  - `workflow` `__main__.py`: Uvicorn exits with code 3 when it cannot start, not 1, so T-4.17 fails first too. `main` catches the `SystemExit` from `uvicorn.run` only when its code is 3 and exits 1, with no second log line. Any other exit code or exception passes through unchanged, and a clean shutdown still exits 0. T-4.53 fails first. T-4.54 and T-4.55 protect existing behavior and are expected to pass at once (design 2.7).
  - Commits: `test(integration)`, `test(workflow)`, `feat(workflow)`, `docs(repo)`, `feat(history)`
  - Tests: F-4.13, T-4.15, T-4.16, T-4.17, T-4.53, T-4.54, T-4.55
  - Req: R15.1-R15.3

- [x] 4.3 A high priority request ends up assigned to `on-call`
  - `tests/integration/automation.test.ts`, first part, as in design 2.6. Behavior from Part 3, so expected to pass at once.
  - Commits: `test(integration)`
  - Tests: T-4.7, T-4.8
  - Req: R4.1-R4.3

- [x] 4.4 A request created while `workflow` is stopped is processed after it restarts
  - `tests/integration/automation.test.ts`, second part, using `stopWorkflow()` and `startWorkflow()` with the same data dir. Expected to pass at once.
  - Commits: `test(integration)`
  - Tests: T-4.9, T-4.10
  - Req: R5.1, R5.2

- [x] 4.5 Every internal endpoint rejects no token, a wrong token and another service's token
  - `tests/integration/tokens.test.ts`, the table in design 2.6, one test per endpoint and case. Each rejection body is checked as an `ApiError` with the expected `code`. Expected to pass at once.
  - Commits: `test(integration)`
  - Tests: T-4.11, T-4.12, T-4.13, T-4.14
  - Req: R6.1-R6.5

- [x] 4.6 `web`: status bar showing each service up or down
  - Feature `web/src/features/health/` as in design 2.8: `healthSchema`, `HealthClient`, `HttpHealthClient`, `createHealthClients`, `HealthClientsProvider`, `useServiceHealth`, `ServiceState`, `StatusBar` and `index.ts`. Three states, each shown as text.
  - Realtime feature: `LiveConnection` and `ConnectionState`, implemented by `WebSocketSource`, and `useLiveConnection`, exported from `index.ts`. `useLiveEvents`, `LiveEventHandlers` and their existing tests do not change.
  - `Providers` creates the health clients once. `page.tsx` renders `<StatusBar realtime={useLiveConnection()} />` in the header.
  - Verify: with `npm run dev`, the bar shows `checking`, then all three up. Stop `workflow`: `workflow: down` within about 5 seconds, and the list still works (F-4.3).
  - Commits: `test(web)`, `feat(web)`
  - Tests: F-4.2, F-4.3, F-4.4, F-4.5, F-4.15, T-4.18, T-4.19, T-4.20, T-4.21, T-4.22, T-4.23, T-4.24, T-4.25, T-4.26, T-4.27, T-4.48
  - Req: R7.1-R7.10

- [x] H2 Event log integrity
  - `createApp` takes an optional `files` and passes it to `JsonlEventStore.open` (test seam for T-4.32 and T-4.49, default unchanged, design 2.9). T-1.52 now expects two log entries, the restore failure and the real error, because its folder setup also makes the rollback fail.
  - `JsonlEventStore`: injected `files`, the tracked `size`, the rollback on a failed append, and the refused-writes state with `eventLogUnavailable()` as a known `ApiError`, as in design 2.9. The rollback failure is logged once. Reads keep working.
  - `eventSchema`: the union on `type` with the title and assignee rules. `open` checks the `seq` order. The last-line rules and the existing tests do not change.
  - Commits: `test(history)`, `feat(history)`
  - Tests: T-4.28, T-4.29, T-4.30, T-4.31, T-4.32, T-4.33, T-4.34, T-4.35, T-4.36, T-4.37, T-4.38, T-4.49
  - Req: R16.1-R16.5

- [x] H3 Publishing to `realtime` follows no redirect
  - `HttpEventPublisher.send` adds `redirect: 'error'`, as in design 2.10. Tests use two local `node:http` servers on free ports.
  - Commits: `test(history)`, `feat(history)`
  - Tests: T-4.39, T-4.40
  - Req: R17.1-R17.3

- [x] H4 Health check open to any caller
  - `createApp.ts`: `GET /health` moves above the caller middleware, right after `cors`, and the hand-written `/health` exemption is removed, as in design 2.11.
  - Commits: `test(history)`, `feat(history)`
  - Tests: T-4.41, T-4.42
  - Req: R18.1, R18.2

## B13: End to end

Branch: `b13-end-to-end`. Order: 4.7 with H5, then 4.8, 4.9, 4.10, 4.11, 4.12, 4.13.

Start: If an optional UI polish part is added to SPEC.md and built before B13, B13 starts after it is merged. Otherwise B13 starts after B12.

The B13 pull request is opened as a draft. The user marks it ready for review.

The sandbox cannot run Playwright. Every end-to-end result comes from the `e2e` job, and each tick links the passing run.

- [x] 4.7 Playwright setup, starting all services with test tokens and clean data
  - `tests` dev dependencies: `@playwright/test` and `@axe-core/playwright` (check the versions on npm first). `tests/playwright.config.ts` as in design 2.12, serving the non-demo static build from `web/out` on `127.0.0.1:3000`. `build:e2e` and `test:e2e` scripts. `.gitignore` adds the three paths in design 2.2.
  - `tests/e2e/fixtures.ts` (worker-scoped `system` fixture) and `tests/e2e/page.ts` (locator helpers, unique titles), as in design 2.12.
  - `chore(repo)`: the `concurrency` block and the `e2e` job in design 2.15. Check the current major tags of `actions/cache` and `actions/upload-artifact` before adding them.
  - The `e2e` job must run on draft pull requests: no `if` on `github.event.pull_request.draft`, and the `pull_request` trigger keeps its default event types. Check this on the draft B13 pull request, whose `e2e` job must run.
  - Verify: the B13 pull request's `e2e` job passes, and its duration is recorded in the pull request.
  - Commits: `chore(e2e)`, `chore(repo)`, `test(e2e)`
  - Tests: T-4.43
  - Req: R8.1-R8.9
  - Passed: https://github.com/JEWKoh/request-tracker/actions/runs/50598823042. The `e2e` job ran on the draft pull request #38 and took 1 min 5 s.

- [x] H5 `next build` on pull requests *(no test)*
  - The "Build web" step of the `e2e` job runs `npm run build:e2e -w tests`, which is `next build` for `web` with demo mode off. It is added in the same `chore(repo)` commit as the job.
  - Verify: the `e2e` job on the B13 pull request shows the "Build web" step running `next build`, and a failed build would fail the job at that step.
  - Commits: none of its own (part of the 4.7 `chore(repo)` commit)
  - Tests: none
  - Req: R19.1, R19.2
  - Passed: https://github.com/JEWKoh/request-tracker/actions/runs/50598823042. The "Build web" step ran `next build`.

- [x] 4.8 Create, edit, view history, undo
  - `tests/e2e/core.spec.ts`, the 4.8 row of design 2.13. Behavior from Part 1, so expected to pass on the first run.
  - Commits: `test(e2e)`
  - Tests: F-4.6
  - Req: R9.1-R9.4
  - Passed: https://github.com/JEWKoh/request-tracker/actions/runs/50599014781 (F-4.6).

- [x] 4.9 A change in one browser context appears in another
  - `tests/e2e/live.spec.ts`, the 4.9 row of design 2.13: create, edit and undo in A, each seen in B without a reload. It covers the scenario of F-2.13. Expected to pass on the first run.
  - Break check (design 2.19): on the throwaway branch `e2e-break-check` and its draft pull request marked "Do not merge", push one commit in which `useLiveEvents` ignores every message. Confirm the `e2e` job fails on F-4.7. Record the run link and every test that failed.
  - Verify: the passing `e2e` run on the B13 pull request, and the failing run from the break check.
  - Commits: `test(e2e)` on the batch branch. The break commit stays on the throwaway branch only.
  - Tests: F-4.7
  - Req: R10.1-R10.5
  - Passed: https://github.com/JEWKoh/request-tracker/actions/runs/50600331279 (F-4.7). Break check: https://github.com/JEWKoh/request-tracker/actions/runs/50599826438 failed F-4.7, F-4.8 and F-4.9/F-4.10/F-4.11.

- [x] 4.10 A high priority request assigns itself to `on-call`
  - `tests/e2e/automation.spec.ts`, the 4.10 row of design 2.13. It covers the scenario of F-3.13. Expected to pass on the first run.
  - Break check (design 2.19): after the 4.9 break run has finished, push a second commit to `e2e-break-check` that undoes the 4.9 break and makes `HighPriorityHandler` return without calling `history`. Confirm the `e2e` job fails on F-4.8. Record the run link and every test that failed.
  - Then close the draft pull request without merging and delete `e2e-break-check`, locally and on GitHub. The B13 pull request records both run links, the failed tests in each, and that the branch was deleted.
  - Verify: the passing `e2e` run on the B13 pull request, and the failing run from the break check.
  - Commits: `test(e2e)` on the batch branch. The break commit stays on the throwaway branch only.
  - Tests: F-4.8
  - Req: R11.1, R11.2
  - Passed: https://github.com/JEWKoh/request-tracker/actions/runs/50600331279 (F-4.8). Break check: https://github.com/JEWKoh/request-tracker/actions/runs/50600076900 failed F-4.8 and F-4.9/F-4.10/F-4.11. Draft PR #39 closed unmerged, branch `e2e-break-check` deleted locally and on GitHub.

- [x] 4.11 The app works with `workflow` stopped, and the waiting request is processed after it restarts
  - `tests/e2e/workflow-down.spec.ts`, the 4.11 row of design 2.13, with `test.setTimeout(90_000)` and a `finally` that starts `workflow` again. It covers F-3.8 and F-3.15, and no other Part 3 scenario. Expected to pass on the first run.
  - Commits: `test(e2e)`
  - Tests: F-4.9, F-4.10, F-4.11
  - Req: R12.1-R12.7
  - Passed: https://github.com/JEWKoh/request-tracker/actions/runs/50599464298 (F-4.9, F-4.10 and F-4.11 in one test, 7.6 s).

- [x] 4.12 Automated accessibility checks on the main screens with `@axe-core/playwright`
  - `tests/e2e/accessibility.spec.ts` for the four screens in design 2.14, with the WCAG 2.0-2.2 A and AA tags, failing on any violation.
  - `tests/e2e/layout.spec.ts`, one test per width (320, 768 and 1280 px) on the same four screens, as in the layout check in design 2.14: `scrollWidth` no larger than `clientWidth` with `expect.soft`, and one full-page screenshot per width saved to `tests/layout-screenshots/`. No new package.
  - `chore(repo)`: in the `e2e` job, after the existing upload step, an `actions/upload-artifact` step named `layout-screenshots` with `if: ${{ !cancelled() }}` and `retention-days: 3`, as in design 2.15. The same commit adds `tests/layout-screenshots/` to `.gitignore`. Use the major tag already checked in 4.7.
  - The screenshots and the passing run are evidence for the Part 4a user check F-4a.9. The agent does not tick F-4a.9. It gives the user the run link and the artifact name, and says that the artifact expires 3 days after the run.
  - First run both specs on the `e2e-break-check` draft pull request, before the 4.9 break commit, so that the batch branch only receives green pushes.
  - If the accessibility checks find violations, list each one (rule id, impact, screen) in the B13 pull request, and fix only those, each with the smallest change to `web`. If the layout check finds overflow, list each screen and width the same way and fix only those with the smallest CSS change. Push the `test(e2e)` commit, the CI commit and the fixes together.
  - Verify: the passing `e2e` run lists the `layout-screenshots` artifact with three images and an expiry 3 days after the run.
  - Commits: `test(e2e)`, `chore(repo)`, then `feat(web)` only if there are violations or overflow to fix
  - Tests: F-4.12, T-4.44, T-4.45, T-4.46, T-4.47, F-4.16, T-4.50, T-4.51, T-4.52
  - Req: R13.1-R13.8
  - Passed: https://github.com/JEWKoh/request-tracker/actions/runs/50600331279 (T-4.44 to T-4.47, T-4.50 to T-4.52). No axe violations and no overflow, so no `web` change. The `layout-screenshots` artifact holds 3 images and expires 2026-12-23.

- [x] 4.13 Final README with architecture diagram, zero trust model and limitations *(no test)*
  - Rewrite the README as in design 2.16. It says that CI does not run the integration tests yet, and makes no WCAG compliance claim.
  - Verify: the 4.13 row of design 2.20 (F-4.14).
  - Commits: `docs(repo)`
  - Tests: F-4.14
  - Req: R13.4, R14.1-R14.8
  - Passed: Checked against behavior that exists, with `npm run dev` run from a clean `.env` setup: all three `/health` answers, the page, CORS for `WEB_ORIGIN`, a high priority request assigned to `on-call`, `--data-dir`, and the missing `.venv` line with the other three processes still running. Typecheck, unit tests of every package (history 256, realtime 98, web 467, workflow 230) and 21 integration tests pass locally.

## Part 4 completion

The agent ticks these only after they pass. The user checks in Parts 2, 3 and 4a are ticked only by the user.

- [x] All unit, component, integration and end-to-end tests pass, with none skipped, in every package (R20.1)
  - Evidence (reported by the user): the `test` job passes in run https://github.com/JEWKoh/request-tracker/actions/runs/50624143580 on `6e58730`, with `history` 418, `realtime` 98 and `web` 555 tests plus the `workflow` tests, none skipped. The agent checked the run log: all four counts match, `workflow` shows 230 passed, and the `e2e` job passed 12 of 12 with no skipped test.
- [x] All flows in tasks 4.8-4.11 pass in GitHub Actions, with the run linked (R20.3)
  - Evidence (reported by the user): the `e2e` job passed 12 of 12 tests in run https://github.com/JEWKoh/request-tracker/actions/runs/50605063825, and passes again in run https://github.com/JEWKoh/request-tracker/actions/runs/50624143580 on `6e58730`. The agent checked both run logs: each shows 12 passed, including F-4.8 and the F-4.9, F-4.10 and F-4.11 test.
- [x] Coverage reported for every area in `SPEC.md` section 8. If an area is below target, list the important untested behavior and ask before writing more tests (R20.2)
  - Evidence (reported by the user): `history` domain 100% (target 90%), `history` API 99.3% (target 80%), `web` 98.7% (target 70%), `realtime` 88.8% (target 80%), `workflow` 99% (target 80%). No area is below target.
- [x] `npm audit` run in the root and in each Node package including `tests`, and `.venv/bin/pip-audit -r requirements.txt` in `services/workflow`, with the results reported and no automatic upgrades (R20.4)
  - Evidence (reported by the user): `npm audit` found 0 vulnerabilities in every package, and `pip-audit` found none.
- [x] Senior review of the B12 and B13 pull requests complete, as in `SPEC.md` section 13 (R21.1)
  - Evidence (reported by the user): senior review done with no Critical findings. The fixes were merged in PR #38.
- [x] Junior review of the code complete after B13 is merged, as in `SPEC.md` section 13 (R21.2, R21.3)
  - Evidence (reported by the user): junior review done with no Critical findings. The Required items were fixed in PR #38.
- [x] The passing `e2e` runs for F-4.7 and F-4.8 given to the user as evidence for the Part 2 user check F-2.13 and the Part 3 user check F-3.13. The agent does not tick either (R21.4)
  - Evidence (reported by the user): the user received the passing `e2e` runs and viewed them.
- [x] The passing `e2e` run and its `layout-screenshots` artifact given to the user as evidence for the Part 4a user check F-4a.9. The agent does not tick it (R21.4)
  - Evidence (reported by the user): the user received the passing `e2e` run and the `layout-screenshots` artifact and viewed them.
