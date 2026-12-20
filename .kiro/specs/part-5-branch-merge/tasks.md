# Tasks: Part 5 Branch and Merge

Derived from the approved `design.md` and `requirements.md`. Batches and task numbers are those of `SPEC.md` section 2. If this file and `SPEC.md` disagree, `SPEC.md` wins.

Notation:
- **Req** lists requirement criteria, for example R3.6 is Requirement 3, criterion 6. R6.1-R6.8 and R7 apply to every task.
- **Tests** lists the test spec IDs from `design.md` sections 3 and 4. Each ID is in exactly one task, and each test name starts with its ID. The F rows and T rows of a task are written together.
- **Commits** gives the commit types and scope in order. Scope is `history` for 5.1-5.3 and `web` for 5.4.

## Before B14

- The three Part 5 documents are approved and merged into `main`.
- The user has approved the `SPEC.md` changes listed under "Mismatches" at the end (R6.3). No code is written before that.
- B14 starts only when the user asks.

## How to work each task

These steps come from `SPEC.md` sections 1, 13 and 14.

1. Write the failing tests listed for the task. Run them and confirm they fail for the expected reason.
2. Write the least code that makes them pass. Run only the affected tests while working.
3. Tick the task here only after its tests pass. Update `PROGRESS.md`. Commit and push to the batch branch. Push only when the latest commit is green.
4. When the batch is done, run `npm test --workspaces --if-present` and the `typecheck` script of each package changed. Open one pull request into `main`. Stop. Do not start the next batch.

## B14: Branch and merge logic

Branch: `b14-branch-merge`. All code is in `services/history/`. Order: 5.1, 5.2, 5.3. B14 is one pull request, so the gap noted in 5.2 is never on `main`.

- [x] 5.1 `history`: branch a draft from any past event
  - `domain/draft.ts` (`fieldsAt`, `foldDrafts`, types), `repositories/` draft store and schema, `DraftService` create and edit, the routes `POST /requests/:id/drafts` and `PATCH /drafts/:draftId`, the 401 middleware for the new `POST` routes, `draftsFile` in `createApp` and `parseArgs`, and the startup check of drafts against the log. As in design 2.1-2.6.
  - `TrackerService`: make `runExclusive` and `append` public. No other change.
  - The edit endpoint is built here because it has no task of its own. See "Mismatches".
  - Existing tests: `parseArgs.test.ts` T-4.2 expects three files instead of two. Change only the expected object.
  - Commits: `test(history)`, `feat(history)`
  - Tests: F-5.1, F-5.2, T-5.1, T-5.2, T-5.3, T-5.4, T-5.5, T-5.6, T-5.7, T-5.8, T-5.9, T-5.10, T-5.11, T-5.12, T-5.13, T-5.14, T-5.15, T-5.16, T-5.17, T-5.18, T-5.19, T-5.20
  - Req: R1.1-R1.11, R5.1-R5.8

- [x] 5.2 `history`: merge with no conflicts
  - `domain/merge.ts` `planMerge` for the cases without a conflict, `DraftService.merge`, the route `POST /drafts/:draftId/merge`, the `conflict` error code for a merged draft, and the check in edit that refuses a merged draft.
  - `planMerge` leaves the case "both sides changed a field to different values" to 5.3. No test covers it here.
  - No change to `buildUndo`, the reducer or the publisher.
  - Existing tests: none.
  - Commits: `test(history)`, `feat(history)`
  - Tests: F-5.3, F-5.4, F-5.5, F-5.6, T-5.21, T-5.22, T-5.23, T-5.24, T-5.25, T-5.26, T-5.27, T-5.28, T-5.29, T-5.30, T-5.31, T-5.32, T-5.33, T-5.34
  - Req: R2.1-R2.10, R5.1-R5.9

- [x] 5.3 `history`: detect a conflict when both sides changed the same field
  - `planMerge` conflict and resolution cases, `MergeConflictError`, the optional `conflicts` list in the 409 body (`ApiError` carries it), and `resolutions` in the merge body.
  - Existing tests: none.
  - Commits: `test(history)`, `feat(history)`
  - Tests: F-5.7, F-5.8, F-5.9, T-5.35, T-5.36, T-5.37, T-5.38, T-5.39, T-5.40, T-5.41, T-5.42, T-5.43
  - Req: R3.1-R3.8, R5.9

B14 is done when its tests, `npm test --workspaces --if-present` and `npm run typecheck -w history` pass. Open one pull request for the senior review, then stop.

## B15: Conflict UI

Branch: `b15-conflict-ui`. All code is in `web/`.

- [x] 5.4 `web`: conflict resolution screen
  - `requests/api`: draft and conflict schemas, `createDraft` and `mergeDraft` on `HttpClient`, `DraftClient`, `createDraftClient`, `DraftClientProvider`. As in design 2.8.
  - `history`: the "Create draft" button in `HistoryPanel`, `DraftsPanel`, `ConflictScreen`, their hooks. `useUiStore`: draft references only.
  - `globals.css`: the new rules.
  - The create and merge controls are built here because no other task has them. See "Mismatches".
  - Existing tests: none. The `TrackerClient` contract tests and the `DemoClient` tests are not edited.
  - Commits: `test(web)`, `feat(web)`, `docs(repo)`
  - Tests: F-5.10, F-5.11, F-5.12, F-5.13, F-5.14, F-5.15, F-5.16, T-5.44, T-5.45, T-5.46, T-5.47, T-5.48, T-5.49, T-5.50, T-5.51, T-5.52, T-5.53, T-5.54, T-5.55, T-5.56, T-5.57, T-5.58, T-5.59, T-5.60, T-5.61, T-5.62
  - Req: R4.1-R4.18
  - Final step: Update the README: the draft and merge behaviour, drafts.jsonl in the data-files paragraph, and the two known limits (no list endpoint, so after a reload web can't offer to merge a draft; and 'theirs' takes the live value at merge time).

B15 is done when its tests, `npm test --workspaces --if-present` and `npm run typecheck -w web` pass. Open one pull request for the senior review, then stop.

## Part 5 completion

Part 5 is done when all tests pass, coverage meets `SPEC.md` section 8, and the senior review is done. There is no junior review (R7.2). The agent ticks an item only after it passes.

- [x] All unit, component and API tests pass, with none skipped (R7.1)
  - Evidence (checked by the agent on `main` at `523de7c`, which has the same tree as the PR #44 head `5221bfb`): `history` 418 tests, `realtime` 98, `web` 555, none skipped. The counts match the ones reported by the user.
  - Evidence (checked by the agent in GitHub Actions): CI run [50618488594](https://github.com/JEWKoh/request-tracker/actions/runs/50618488594) on `5221bfb`: job `e2e` succeeded, and job `test` (typecheck, unit tests and `workflow` pytest) succeeded. CI runs on pull requests only, so no run exists for the merge commit itself.
- [x] Coverage reported per area: `history` domain (`services/history/src/domain/`) against 90%, `history` API against 80%, `web` against 70%. If an area is below target, list the important untested behavior and ask before writing more tests (R7.1, R7.3)
  - Evidence (reported by the user): `history` domain 98.59%, `history` API 97.37%, `web` 98.12% (measured before the last fix round).
  - Evidence (checked by the agent, statements, `main` at `523de7c`): `history` domain 98.59% (matches). `web` 98.14%, which replaces the 98.12% above. `history` API (`routes/`, `services/` and `repositories/` together) 97.98%, which does not match the reported 97.37%; the agent could not reproduce that number, and both are above the 80% target.
  - No area is below target.
- [x] Senior review of the B14 and B15 pull requests complete, as in `SPEC.md` section 13 (R7.1)
  - Evidence (reported by the user): senior review done with no Critical findings. The Required item, a design update for focus and Cancel, was fixed in PR #44.
  - Checked by the agent: PR #44 changed `design.md` for T-5.56 (focus goes to the "Drafts" heading, "Complete merge" and "Cancel" are disabled while the call is pending). The review findings themselves were not checked.
- [x] `npm audit` run and reported, as at the end of every part (`SPEC.md` section 7). Not a done condition
  - Evidence (checked by the agent on `main` at `523de7c`, nothing upgraded): `npm audit` found 0 vulnerabilities in the root, `services/history`, `services/realtime`, `web` and `tests`. All five share the root `package-lock.json`. `pip-audit` 2.10.1 on `services/workflow/requirements.txt` and `requirements-dev.txt` found no known vulnerabilities.

## Mismatches with `SPEC.md`

The work fits the numbers 5.1-5.4 and the batches B14-B15. No number was added. These points do not fit, or need a `SPEC.md` change that is not made here:

1. **Draft edit** (`PATCH /drafts/:draftId`) is in none of tasks 5.1-5.4. It is built in 5.1.
2. **Create and merge controls** in `web` are not in task 5.4, which names only the conflict screen. They are built in 5.4.
3. **Resolutions** in the merge request are not in 5.2 or 5.3, which name merge and detection. They are built in 5.3.
4. **Error table (section 5):** needs a row `409 conflict`, and `ApiError` needs an optional `conflicts` list for that code. Both follow from the error-code decision and R3.7.
5. **Check order (section 5):** names the 401 only for `PATCH`. The new `POST` endpoints get it too, by the Authorization decision. The 401 gap for `POST /requests` and undo in `PROGRESS.md` stays open.
6. **`history` endpoint table (section 5):** needs the three new endpoints. The `TrackerClient` text ("one method per `history` endpoint") needs a note: the draft calls are in a separate `DraftClient`, and there is no client method for the draft edit.
7. **`--data-dir` and data files (section 5, README):** `drafts.jsonl` is a third file. The README paragraph on data files lists two. Task 5.4 includes the README update, as its final step.
8. **Section 8 targets** have no Part 5 row. The existing areas are used: `history` domain 90%, `history` API 80%, `web` 70%.
9. **Section 2, Part 5** has no "done when" line. `requirements.md` R7 defines it from the user's decision.
10. **No list endpoint:** `web` can merge only the drafts that the current page created. After a reload, it cannot offer them.
11. **Test IDs** use the part prefix of every earlier part (`F-5.n`, `T-5.n`). No Part 5 ID existed, so they start at 1.
