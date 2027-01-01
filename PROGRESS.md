# Progress

- Status: Parts 1 to 6 are merged to `main`. Part 6 (hardening, round 2) was merged through pull request #52 (merge commit `24032d4`), and every task 6.1 to 6.27 is ticked in `.kiro/specs/part-6-hardening-2/tasks.md`.
- Tests, from CI [run 53072937630](https://github.com/JEWKoh/request-tracker/actions/runs/53072937630) on PR #52: `history` 494, `realtime` 126, `web` 580, `workflow` 232 (1 pytest warning), integration 21, e2e 12 Playwright tests. The earlier local counts for `realtime` (124) and `web` (578) are superseded. Coverage (statements / branches / functions / lines), measured locally on the branch because CI does not show it: `history` 95.90 / 93.50 / 95.10 / 96.66, `realtime` 89.94 / 92.10 / 90.56 / 90.25, `web` 98.31 / 95.25 / 96.59 / 99.01, `workflow` 99% of statements. No figure is lower than before Part 6 began. `npm audit` found 0 vulnerabilities after `ws` moved to 8.23.4, and `pip-audit` found none in `services/workflow` (both measured locally on the branch).
- CI jobs `test` and `e2e` passed on PR #52 ([run 53072937630](https://github.com/JEWKoh/request-tracker/actions/runs/53072937630)). That run verifies the Playwright tests, including `workflow-down.spec.ts`.

## Open
- The B12 browser check of the status bar with `npm run dev` (4.6) was never run.
- Part 5 known limit: `history` has no endpoint that lists drafts, so after a reload the page cannot offer to merge a draft.
- Starlette `TestClient` warns that `httpx` is deprecated in favour of `httpx2`. Revisit if `httpx2` is added to the spec.
- `HttpHealthClient` keeps its `AbortController` and `setTimeout`, because T-4.59 and T-4.60 would have to change to use `AbortSignal.timeout`.
- The `workflow-down` end-to-end test waits for two failed delivery log lines after the create, because the outbox retries the first waiting event and never tries the new one while `workflow` is down.
