# Tasks: Part 4a UI Polish

Derived from the approved `design.md` and `requirements.md`. Batches and task numbers are those of `SPEC.md` section 2 and the Part 4a build plan. If this file and `SPEC.md` disagree, `SPEC.md` wins.

Notation:
- **Req** lists requirement criteria, for example R4.3 is Requirement 4, criterion 3.
- **Tests** lists the test spec IDs from `design.md` sections 3 and 4. Each ID is in exactly one task. Each test name starts with its ID, for example `it('T-4a.1 ...')`. An F row is covered by the component or page test of the same task, and the F rows and T rows of a task are written together. F-4a.9 and F-4a.10 are user checks in the completion list at the end, not in a task.
- **Existing tests** gives the assertions that an existing test makes on a string or label that `SPEC.md` changes. Counts come from design section 2.10.
- **Commits** gives the commit types and scopes in order. Every Part 4a commit has the scope `web`, except task 4a.8 (`repo`).

## Before B11a

- `SPEC.md` pull request #30 and the Part 4a documents (`requirements.md`, `design.md`, `tasks.md`) are approved and merged into `main`. B11a does not start until they are, and until the user asks.

## How to work each task

These steps come from `SPEC.md` sections 1, 13 and 14 and apply to every task.

1. Write the failing tests listed for the task. Run them and confirm they fail for the expected reason. Where a test covers behavior that already exists, the task says it is expected to pass at once.
2. Write the least code that makes them pass. Run only the affected tests while working.
3. Update the existing assertions listed under **Existing tests**, in the same `feat(web)` commit as the code that changes the string. Change only the expected string or label. Do not weaken or delete an assertion, and do not edit test names.
4. Tick the task here only after its tests or verification pass. Update `PROGRESS.md` (25 lines at most while it holds the Part 4 list). Commit and push to the batch branch. Push only when the latest commit is green.
5. When the batch is done, run `npm test --workspaces --if-present` and `npm run typecheck -w web`. Open one pull request into `main`. Its description lists the number of existing assertions touched, per string changed (R13.8). Stop. Do not start the next batch.

These rules apply throughout: R13.1-R13.7 (`web` only, no new packages, no form library, plain React state, reuse existing code, no new features), TypeScript `strict` with no `any`, and `SPEC.md` section 11 (accessibility). Do not claim WCAG compliance anywhere.

## B11a: Forms

Branch: `b11a-form-validation`. Order: 4a.1, 4a.2, 4a.3, 4a.4.

- [x] 4a.1 `web`: `validateRequestFields` and the assignee options constant
  - `schemas.ts`: export `TITLE_MAX_LENGTH = 200` and use it in `titleSchema`. The messages in `titleSchema` do not change.
  - `features/requests/lib/validateRequestFields.ts` as in design 2.2.
  - `features/requests/components/options.ts`: add `assigneeOptions` as in design 2.3. Do not export it from `index.ts`.
  - All tests are new and fail first.
  - Existing tests: none.
  - Commits: `test(web)`, `feat(web)`
  - Tests: T-4a.1, T-4a.2, T-4a.3, T-4a.4, T-4a.5, T-4a.6, T-4a.7, T-4a.8, T-4a.9, T-4a.10, T-4a.11
  - Req: R1.1-R1.10, R2.1, R2.2, R2.4, R2.5

- [x] 4a.2 `web`: create form with the title placeholder, helper text, error behaviour and priority select
  - `features/requests/hooks/useTitleValidation.ts` as in design 2.2. `useState` only.
  - `shared/ui/Input.tsx`: optional `hint` and `count` props, rendered as plain `<p>` elements. `aria-describedby` lists the error, then the hint. The count is not linked and not a live region.
  - `CreateRequestForm.tsx`: label `Title (required)`, the placeholder, the hint, the count when the trimmed length is more than 160, `validateRequestFields` in place of `titleSchema.safeParse`, and the touched rule. On an invalid submit: no call, the error shows, focus goes to the title. The form still sends `{ title, priority, actor }` and has no assignee control.
  - No CSS is added in this task. Styling comes in 4a.7.
  - T-4a.18, T-4a.21, T-4a.25 and F-4a.11 test behavior that exists today and are expected to pass at once.
  - Existing tests: 18 `getByLabelText('Title')` lines in 5 files (`page.demo-runs.test.tsx` 1, `page.live.test.tsx` 2, `page.test.tsx` 8, `CreateRequestForm.test.tsx` 6, `ViewingAsSelect.test.tsx` 1, to be counted again when the work starts), and 3 `toHaveAccessibleDescription` lines (`page.test.tsx` F-1.6, `CreateRequestForm.test.tsx` T-1.64 twice). One line, `page.test.tsx` F-1.6, has both the label and the message to change. The new strings are `Title (required)`, `Enter a title. Up to 200 characters.` and `Title must be 200 characters or fewer. You have 201. Up to 200 characters.`
  - Commits: `test(web)`, `feat(web)`
  - Tests: F-4a.1, F-4a.2, F-4a.3, F-4a.4, F-4a.5, F-4a.6, F-4a.11, F-4a.26, T-4a.14, T-4a.15, T-4a.16, T-4a.17, T-4a.18, T-4a.19, T-4a.20, T-4a.21, T-4a.25
  - Req: R3.1-R3.5, R3.7-R3.11, R4.1-R4.4

- [x] 4a.3 `web`: edit form with the shared validation and the assignee select
  - `features/requests/lib/assigneeSelectOptions.ts` as in design 2.3.
  - `EditRequestForm.tsx`: label `Title (required)`, the placeholder, the hint, the count and the touched rule as in the create form. The assignee text input becomes a `Select` from `assigneeSelectOptions(request.assignee)`, with `''` meaning `null`. Remove the `assigneeSchema` call. On an invalid submit: `update.reset()`, the error shows, focus goes to the title, nothing is sent.
  - Keep `draftChanges`, Save disabled with no change, the optimistic update with rollback, and the page's `key` that restarts the form after an undo.
  - Existing behavior is covered by the existing tests. T-4a.30, F-4a.16 and F-4a.17 are expected to pass at once, and add a test only if one is missing.
  - Existing tests: 9 `getByLabelText('Title')` lines for the edit form (`page.test.tsx` 7, `EditRequestForm.test.tsx` 2). The new label is `Title (required)`.
  - Commits: `test(web)`, `feat(web)`
  - Tests: F-4a.12, F-4a.13, F-4a.14, F-4a.15, F-4a.16, F-4a.17, T-4a.12, T-4a.13, T-4a.26, T-4a.27, T-4a.28, T-4a.29, T-4a.30
  - Req: R2.3, R2.6, R4.5, R5.1-R5.7

- [x] 4a.4 `web`: after a successful create, the form clears, focus returns and "Request created." is announced
  - `CreateRequestForm.tsx`: a `<p aria-live="polite">` that is always in the form, with no `role`. On success: clear the title, reset the priority to Normal, reset the validation state, focus the title, set the message. Clear the message when the user types in the title and at the start of a submit.
  - Do not give the message `role="status"`. The page already has that role in the live-updates region, and F-2.9 and F-2.10 use `getByRole('status')`.
  - Existing tests: none.
  - Commits: `test(web)`, `feat(web)`
  - Tests: F-4a.7, F-4a.8, T-4a.22, T-4a.23, T-4a.24
  - Req: R6.1-R6.5

B11a is done when its tests, `npm test --workspaces --if-present` and the `web` typecheck pass. Open one pull request, then stop.

## B11b: Layout and states

Branch: `b11b-layout-states`. Start it from `main` after B11a is merged. Order: 4a.5, 4a.6, 4a.7, 4a.8.

- [x] 4a.5 `web`: one responsive layout at 768 px, the header unchanged, focus on the detail heading and the selected-row marker
  - `globals.css`: `@media (min-width: 50rem)` becomes `@media (min-width: 768px)`. Add the `.request-item[aria-current='true']` marker (2 px accent border, light background, inset left bar). Add `max-width: 100%` for controls. Keep `overflow-wrap: anywhere` and `flex-wrap`.
  - `RequestList.tsx`: `aria-current="true"` on the selected row, `aria-pressed` kept, and an optional `onSelect` prop called after `selectRequest`.
  - `EditRequestForm.tsx`: a `headingRef` prop and `tabIndex={-1}` on the `h2`.
  - `app/page.tsx`: `handleSelect`, `focusRequests` and the effect in design 2.6. The header markup is not edited.
  - Verify: run `npm run build -w web` and check that the built HTML has the default viewport meta tag, and that no zoom limit is set (R8.8).
  - T-4a.31, T-4a.34, T-4a.48 and F-4a.24, F-4a.25 test behavior that exists today and are expected to pass at once.
  - Existing tests: none.
  - Commits: `test(web)`, `feat(web)`
  - Tests: F-4a.22, F-4a.23, F-4a.24, F-4a.25, T-4a.31, T-4a.33, T-4a.34, T-4a.35, T-4a.39, T-4a.48
  - Req: R7.1-R7.3, R8.1-R8.8, R9.1, R9.2

- [x] 4a.6 `web`: the hint, the empty list, the loading state and the list error with Retry
  - `app/page.tsx`: the hint in the detail area when nothing is selected.
  - `RequestList.tsx`: `Loading requests…` in `role="status"` (the character is the ellipsis `…`), the new empty text, and a Retry `Button` that calls `refetch` and is disabled while `isFetching`. The existing alert text stays. `Button` is used as it is. Variants come in 4a.7.
  - Existing tests: 17 assertions on `No requests yet.` in 4 files (`page.test.tsx` 9, `page.live.test.tsx` 5, `CreateRequestForm.test.tsx` 2, `RequestList.test.tsx` 1). The new text is `No requests yet. Create the first one above.` Nothing else changes in them.
  - Commits: `test(web)`, `feat(web)`
  - Tests: F-4a.18, F-4a.19, F-4a.20, F-4a.21, T-4a.32, T-4a.36, T-4a.37, T-4a.38
  - Req: R10.1-R10.8

- [x] 4a.7 `web`: custom properties, 44 px targets, button states and badge styles
  - `globals.css`: the properties in design 2.8 in `:root` (type scale, spacing scale, `--target-min`, `--surface`, `--surface-selected`, `--placeholder`, `--border` as `#6b7280`, `--accent-hover`, `--accent-active`, and the badge properties). Replace literal values in the existing rules with the properties. Spacing values move to 4 px steps.
  - Rules in design 2.8: target heights for inputs, selects, buttons and list rows, input font size and line height, the placeholder colour, the page background and the border colours, the button states, no `transition` or `animation`.
  - `shared/ui/Button.tsx`: a `variant` prop. Create and Save stay primary. Undo and Retry become `secondary`.
  - Add the `.field-hint` and `.field-count` rules for the elements added in 4a.2.
  - Verify: the contrast values in design 2.8 are the ones in the file. The layout and look are a user check (F-4a.9).
  - T-4a.44 and T-4a.46 test behavior that exists today and are expected to pass at once. They protect it while the CSS is rewritten.
  - Existing tests: none.
  - Commits: `test(web)`, `feat(web)`
  - Tests: T-4a.40, T-4a.41, T-4a.42, T-4a.43, T-4a.44, T-4a.45, T-4a.46, T-4a.47, T-4a.49
  - Req: R3.6, R11.1-R11.12

- [x] 4a.8 `docs(repo)`: one line in the README features list *(no test)*
  - Add one bullet at the end of the last features list ("Part 3 adds automation"). The line is: "Responsive layout and form validation". It names no part. No heading and no other change. No claim of WCAG compliance.
  - Verify: open `README.md` and check that the diff is one added line.
  - Commits: `docs(repo)`
  - Tests: none
  - Req: R12.1-R12.3

B11b is done when its tests, `npm test --workspaces --if-present` and the `web` typecheck pass. Report `web` coverage. Open one pull request, then stop.

## Part 4a completion

Part 4a is done when all tests pass, coverage in `web` is at or above 70%, and the user has checked the live link. The agent never ticks a user check (R14.5).

- [x] All unit and component tests pass, with none skipped (R14.1)
  - Evidence (reported by the user): the `test` job passes in run https://github.com/JEWKoh/request-tracker/actions/runs/50624143580 on `6e58730`, with `web` 555 tests, none skipped. The agent checked the run log and the count matches.
- [x] `web` coverage is at or above 70%. If it is below, list the important untested behavior and ask before writing more tests (R14.2)
  - Evidence (reported by the user): `web` coverage is 98.7%.
- [x] F-4a.9 User check: at 320, 768 and 1280 px wide there is no horizontal scrolling and the layout matches the rules above.
  - Evidence: Part 4 task 4.12 saves one screenshot per width as the `layout-screenshots` artifact of the `e2e` run. Only the user ticks this item.
  - Evidence (reported by the user): the user viewed the layout screenshots at 320, 768 and 1280 px.
- [x] F-4a.10 User check: submitting an empty title shows the message and moves focus to the title.
  - Evidence (reported by the user): tested on the create form (typing after an empty submit went into the title field) and on the edit form (the message shows and the keyboard opens after one tap of Save).

The accessibility checks in task 4.12 then run on this UI. `PROGRESS.md` then moves to B12.
