# Tasks: Part 6 Hardening, round 2

Derived from `design.md` and `requirements.md`. Batches B16 to B20 and task numbers 6.1 to 6.27 are those of `SPEC.md` section 2. If this file and `SPEC.md` disagree, `SPEC.md` wins.

Notation:
- **Req** lists requirement criteria, for example R3.2 is Requirement 3, criterion 2. R16 and R17.6 apply to every task.
- **Tests** lists the IDs from `design.md` sections 3 and 4. Each ID is in exactly one task, and each test name starts with its ID. The F rows and T rows of a task are written together. IDs of earlier parts that a task completes are named as such and are not new.
- **Commits** gives the commit types and scope in order. One service is one commit. All commits are on the branch `part-6-hardening`.

## Before B17

- The three Part 6 documents and the `SPEC.md` changes are approved by the owner's request for Part 6 (R16.7). No code is written before B16 is committed.
- Part 6 is one branch, `part-6-hardening`, and one pull request for the whole part. The orchestrator pushes. The agent does not.

## How to work each task

These steps come from `SPEC.md` sections 1, 13 and 14.

1. Confirm from the code that the item is still open. If it is done, tick it here and say so.
2. Write the failing tests listed for the task. Run them and confirm they fail for the expected reason. A test that pins a rule that already holds passes at once. Say so in the commit message.
3. Write the least code that makes them pass. Run only the affected tests while working.
4. Tick the task here only after its tests pass. Update `PROGRESS.md`. Commit.
5. At the end of each batch, run `npm test --workspaces --if-present` and the `typecheck` script of each package changed.

## B16: Spec

Branch: `part-6-hardening`. Documents only.

- [x] 6.1 `docs(repo)`: the three Part 6 documents and the `SPEC.md` changes
  - `.kiro/specs/part-6-hardening-2/`, and `SPEC.md` sections 1, 2, 4, 5, 6, 8, 11 as listed under "Mismatches".
  - Existing tests: none.
  - Commits: `docs(repo)`
  - Tests: none *(no test)*. Verified by a script that every F-6 and T-6 ID is in exactly one task.
  - Req: R16.7

## B17: `history` and `realtime`

Order: all `history` tasks, then the `realtime` tasks, then `web` in B19, so each provider is changed before its consumers (`SPEC.md` section 1, Commits).

- [x] 6.2 `history`: park a request that `workflow` rejects
  - `WorkflowDelivery` result with `rejected`, `HttpWorkflowDelivery`, `Outbox` with the limit, the counters and the log lines, as in design 2.2.
  - Existing tests: the two tests `T-3.93 logs one failure line ...` and `T-3.93 logs the status of the first failed attempt only` in `outbox.test.ts` assert that only the first failed attempt is logged. That is the old rule, and R1.5 replaces it. Change only their expected log lines (and the title of the second), and say so in the commit. Every other assertion stays, including that the log never holds the token.
  - Commits: `test(history)`, `feat(history)`
  - Tests: F-6.1, F-6.2, F-6.3, T-6.1, T-6.2, T-6.3, T-6.4, T-6.5, T-6.6, T-6.7, T-6.8
  - Req: R1.1-R1.8

- [x] 6.3 `history`: `WEB_ORIGIN` must be an origin
  - `config/loadConfig.ts`, as in design 2.4.
  - Existing tests: `loadConfig.test.ts` cases that use an origin with a path or a trailing slash, if any, must be looked at first. If one must change, STOP case 4 for this item.
  - Commits: `test(history)`, `feat(history)`
  - Tests: F-6.4, T-6.9, T-6.10
  - Req: R3.1-R3.4

- [x] 6.4 `history`: one `Authorization` rule for every `POST`
  - The middleware in `createApp.ts`, as in design 2.6. Update the comment on the Part 5 rule.
  - Existing tests: `workflowCaller.test.ts` T-3.75 already expects 403 for the `workflow` token on both endpoints, and its last test sends `HISTORY_TO_WORKFLOW_TOKEN` on `POST /requests` and only checks that no token leaks, so neither changes. If another existing test expects a non-`workflow` header to pass on a `POST`, it is the old rule: change only that expectation to 401 and say so.
  - Commits: `test(history)`, `feat(history)`
  - Tests: F-6.5, F-6.6, T-6.11, T-6.12, T-6.13, T-6.14, T-6.15
  - Req: R5.1-R5.6

- [x] 6.5 `history`: token length in code points
  - `config/loadConfig.ts`, as in design 2.7.
  - Commits: `test(history)`, `feat(history)`
  - Tests: F-6.7, T-6.16
  - Req: R6.1-R6.3

- [x] 6.6 `history`: cancel the response body
  - `HttpEventPublisher`, `HttpWorkflowDelivery`, as in design 2.8.
  - Commits: `test(history)`, `fix(history)`
  - Tests: T-6.17, T-6.18, T-6.19
  - Req: R7.1, R7.2

- [x] 6.7 `history`: `undoes` is required on `request.undone` (provider)
  - `repositories/eventSchema.ts`. If a stored or demo `request.undone` without `undoes` must keep loading, STOP case 2 for this item, and the `realtime` and `web` parts of it (6.13, 6.15) stop too.
  - Commits: `test(history)`, `feat(history)`
  - Tests: T-6.20, T-6.21
  - Req: R4.1, R4.4, R4.5

- [x] 6.8 `history`: correct the ID `T-5.23` on the API test
  - Rename the test in `draftMergeApi.test.ts`. Names only.
  - Commits: `test(history)`
  - Tests: T-6.22
  - Req: R13.1, R13.3

- [x] 6.9 `history`: `DraftService` uses a narrow interface, and a linear draft check
  - `DraftWrites` in `TrackerService.ts`, `DraftService`, `createApp` wiring and the startup check, as in design 2.9.
  - Existing tests: `draftApi.test.ts`, `draftConflictApi.test.ts`, `draftMergeApi.test.ts` and `draft.test.ts` must pass unchanged. A test that builds `DraftService` with a `TrackerService` and needs `append` or `runExclusive` is the only case that may change, in its set-up line, and it is said in the commit.
  - Commits: `test(history)`, `refactor(history)`
  - Tests: T-6.23, T-6.24, T-6.25
  - Req: R8.1-R8.4

- [x] 6.10 `history`: one shared append-only JSONL store
  - `repositories/JsonlFile.ts`, `JsonlEventStore.ts`, `JsonlDraftStore.ts`, `StoreUnavailableError`, `apiError.ts`, as in design 2.10. The existing store tests, `faultyFiles.ts` and the integrity tests pass unchanged. STOP case 3 if they cannot.
  - Commits: `test(history)`, `refactor(history)`
  - Tests: T-6.26, T-6.27, T-6.28, T-6.29, T-6.30, T-6.31
  - Req: R9.1-R9.8

- [x] 6.11 `realtime`: ping and pong heartbeat
  - `services/Heartbeat.ts`, the wiring in `createRealtimeServer`, as in design 2.3.
  - Commits: `test(realtime)`, `feat(realtime)`
  - Tests: F-6.8, F-6.9, T-6.32, T-6.33, T-6.34, T-6.35, T-6.36, T-6.37, T-6.58, T-6.59, T-6.60
  - Req: R2.1-R2.7

- [x] 6.12 `realtime`: `WEB_ORIGIN` must be an origin, and token length in code points
  - `config/loadConfig.ts`, as in design 2.4 and 2.7.
  - Commits: `test(realtime)`, `feat(realtime)`
  - Tests: F-6.10, T-6.38, T-6.39, T-6.40
  - Req: R3.1-R3.4, R6.1-R6.3

- [x] 6.13 `realtime`: `undoes` is required on `request.undone`
  - `domain/eventSchema.ts`. Done after 6.7.
  - Commits: `test(realtime)`, `feat(realtime)`
  - Tests: T-6.41, T-6.42
  - Req: R4.2, R4.4

B17 is done when its tests, `npm test --workspaces --if-present` and `npm run typecheck -w history -w realtime` pass.

## B18: `workflow`

- [x] 6.14 `workflow`: check that nothing else is needed
  - Run the `workflow` tests. Add one test that pins the token rule with non-ASCII tokens. No code changes. List the `httpx2` warning under "Skipped".
  - Commits: `test(workflow)`
  - Tests: T-6.43
  - Req: R6.4

B18 is done when `cd services/workflow && .venv/bin/pytest` passes.

## B19: `web`

- [x] 6.15 `web`: pin that `undoes` is required (consumer)
  - A test in the event schema tests. No code change. Done after 6.13.
  - Commits: `test(web)`
  - Tests: T-6.44
  - Req: R4.3, R4.4

- [x] 6.16 `web`: a rejected save keeps the typed values and the focus, and a pending button keeps the focus
  - The edit form, the hook in `shared/hooks` and the pending buttons, as in design 2.11.
  - Existing tests: none may change. The assertions that a pending button is disabled stay.
  - Commits: `test(web)`, `fix(web)`
  - Tests: F-6.11, F-6.12, T-6.45, T-6.46, T-6.47, T-6.61, T-6.62
  - Req: R10.1-R10.5

- [x] 6.17 `web`: refetch the events after 409 `nothing_to_undo`
  - `useUndo`, as in design 2.12.
  - Commits: `test(web)`, `fix(web)`
  - Tests: F-6.13, T-6.48
  - Req: R11.1

- [x] 6.18 `web`: `useUpdateRequest` and `useLiveEvents` use `eventsQueryKey`
  - `useEvents.ts`, `useUpdateRequest.ts`, `useLiveEvents.ts`, as in design 2.12.
  - Commits: `test(web)`, `refactor(web)`
  - Tests: T-6.49, T-6.50, T-6.51
  - Req: R11.2

- [x] 6.19 `web`: request timeout in `HttpClient`
  - `HttpClient.ts`, as in design 2.13. Leave `HttpHealthClient` as it is, and list it under "Skipped".
  - Existing tests: none may change. If a strict assertion on the `fetch` options of a current test fails because of the new `signal`, STOP case 4 for this item.
  - Commits: `test(web)`, `feat(web)`
  - Tests: F-6.14, T-6.52, T-6.53
  - Req: R12.1-R12.4

- [x] 6.20 `web`: a test that `HttpRunsClient` calls `fetch` with no options
  - No code change.
  - Commits: `test(web)`
  - Tests: T-6.54
  - Req: R12.5

- [x] 6.21 `web`: correct the IDs `T-5.50` and `T-5.51` on the hook tests
  - Rename the two tests in `useCreateDraft.test.tsx`. Names only.
  - Commits: `test(web)`
  - Tests: T-6.55, T-6.56
  - Req: R13.2, R13.3

B19 is done when its tests, `npm test --workspaces --if-present` and `npm run typecheck -w web` pass.

## B20: e2e and CI

Playwright cannot run in the development environment. CI runs it, and the agent checks only what it can: `npm run typecheck -w tests` and the workflow files.

- [x] 6.22 `e2e`: T-4.43 asserts the temporary directory is removed
  - `fixtures.ts`, as in design 2.14. This is an existing ID of the Part 4 design, and it is not new.
  - Commits: `test(e2e)`
  - Tests: none new. T-4.43 is the existing ID *(verified by typecheck and by the CI run)*
  - Req: R14.1

- [x] 6.23 `e2e`: split `workflow-down.spec.ts` into steps, and wait before `Unassigned`
  - `workflow-down.spec.ts`, as in design 2.14. F-4.9, F-4.10 and F-4.11 are existing IDs.
  - Commits: `test(e2e)`
  - Tests: T-6.57
  - Req: R14.2, R14.3

- [x] 6.24 `repo`: pin the actions by commit SHA
  - `ci.yml` and `pages.yml`. Each SHA is read with `gh api`, and none is written from memory. An action whose SHA cannot be read stays on its tag and is recorded.
  - Commits: `chore(repo)`
  - Tests: none *(no test)*. Verified by a script that every `uses:` has a 40-character SHA or is in the recorded list
  - Req: R15.1, R15.3

- [x] 6.25 `repo`: the `layout-screenshots` upload does not fail twice
  - `ci.yml`, as in design 2.14.
  - Commits: `chore(repo)`
  - Tests: none *(no test)*. Verified by parsing the YAML
  - Req: R15.2, R15.3

B20 is done when the typecheck passes and the YAML files parse. The CI run on the pull request is the check for 6.22 to 6.25.

## Finish

- [x] 6.26 `docs(repo)`: `PROGRESS.md`, `README.md` and the docs sweep
  - `PROGRESS.md` in 25 lines or fewer, with only what is open. `README.md`: What's next, Status, Tests and proof, Configuration, Security, Known limitations. `docs/ARCHITECTURE.md`, `OPERATIONS.md`, `RUN-LOCALLY.md`, `TESTING.md`, `FEATURES.md`, `LIMITATIONS.md`, `PROCESS.md`, and the `.env.example` files. Search the repo for old wording of each changed behavior. Run the README checker and the link checks.
  - Commits: `docs(repo)`
  - Tests: none *(no test)*. The README checker and its test pass unchanged
  - Req: R17.2-R17.5

- [x] 6.27 `repo`: Part 6 completion
  - Run the full suites, typecheck, `npm audit` in each changed package, `pip-audit`, and the secret scan if the repo has one. Report coverage per area against `SPEC.md` section 8.
  - Commits: `docs(repo)` for the evidence, if any file changes
  - Tests: none *(no test)*
  - Req: R17.1, R17.6

## Part 6 completion

Part 6 is done when all tests pass, coverage meets `SPEC.md` section 8 and has not dropped, and the audits are reported (R17.1). The agent ticks an item only after it passes.

- [x] All unit, component and API tests pass, with none skipped
- [x] Coverage reported per area, and not lower than the baseline: `history` 95.46% statements, `realtime` 88.73%, `web` 98.14%, `workflow` 99%
- [x] `npm audit` and `pip-audit` run and reported
- [ ] CI run on the pull request: jobs `test` and `e2e` succeeded

## Mismatches with `SPEC.md`

A sentence of `SPEC.md` and the code disagree, or `SPEC.md` needs a change that this part makes. The owner's request approves the `SPEC.md` changes. They are made in task 6.1.

1. **Check order (section 5)** names the 401 for `PATCH` and the Part 5 `POST` endpoints. The code also lets a header through on `POST /requests` and on undo. The rule now covers every `POST` (decision 1).
2. **Outbox (section 5)** says "Retry every 5 seconds" with no limit. It now has the parking rule (decision 2). The code logs only the first failed attempt, and the new rule logs every one, so two `T-3.93` tests in `outbox.test.ts` change their expected log lines (task 6.2).
3. **`realtime` (section 5)** has no heartbeat. It now has one (decision 3).
4. **Configuration (section 5)** says `WEB_ORIGIN` is required, and `workflow` also checks that it is an origin. `history` and `realtime` do not. Section 5 now states the rule for all three, and a minimum token length of 32 code points. The section had no minimum, although all three services enforce 32.
5. **Event type (section 5)** says `undoes?: string`. It is required on `request.undone` and absent otherwise.
6. **Persistence (section 5)** does not say what happens to a line that is not valid UTF-8, or that a store that cannot write answers 500. It now does (R9).
7. **`TrackerClient` (section 5)** has no timeout and no rule for a refused undo. It now has both (R11, R12).
8. **Section 1, Workflow** says one pull request per batch, and section 1 Terms says "There are 5" parts. Part 6 is one branch and one pull request, and there are 7 parts (decision 14).
9. **Pausing and resuming** allows 25 lines while `PROGRESS.md` holds the Part 4 hardening list. It now says a hardening list, for Parts 4 to 6.
10. **Section 8 targets** have no Part 6 row. Part 6 keeps the existing areas and adds that coverage does not drop.
11. **Test IDs** `T-5.23` (API level), `T-5.50` and `T-5.51` (hook level) were used at the wrong level. They are renamed to T-6.22, T-6.55 and T-6.56 (R13). The Part 5 documents are not edited, because their rows are right.
12. **`realtime` token length.** The owner named `history` and `workflow`. `realtime` has the same `.length` rule, so it changes too (decision 11).
13. **The pending-button focus** uses restored focus and not `aria-disabled`, because existing tests assert `toBeDisabled()` (decision 10).
14. **Skipped on purpose:** the Starlette `TestClient` `httpx` warning, the `HttpHealthClient` timeout, and the B12 browser check of the status bar.
15. **`T-3.77`** expected 201 for a wrong `Authorization` value on `POST /requests`. It now expects 401, and only that expectation changes (decision 1, task 6.4).
