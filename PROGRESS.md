# Progress

- Status: Parts 1, 2 and 3 are merged to `main`, and so are B11a, B11b, B12 (#37), B13 (#38) and B14 (#43). Open user checks: F-2.13 (Part 2), F-3.13 (Part 3), F-4a.9 and F-4a.10 (Part 4a). Open problems: the B12 browser check of the status bar with `npm run dev` (4.6) was not run
- Current: Batch B15 (task 5.4, `web`) is done on branch `b15-conflict-ui` and its pull request is open for the senior review. history 418 tests (415 before the review fixes), realtime 98, web 555 (471 before B15), web coverage 98% (measured before the review fixes), typecheck clean. The review fixes are done: the workflow token gets 403 on `PATCH /drafts/:draftId` before the body is read, one test covers a draft store that cannot be restored, and every Merge button is disabled while a conflict screen is open or a merge is pending. Design 2.8 and T-5.56 now match the code.
- Next: The user reviews and merges the B15 pull request. Then the Part 5 completion items in `tasks.md`: coverage per area, senior review of B14 and B15, `npm audit`. Open from Part 4: tick "All tests pass" in Part 4 and Part 4a, and "flows 4.8-4.11 pass in GitHub Actions" (needs a linked run). The user ticks F-2.13, F-3.13, F-4a.9 and F-4a.10.

## For the senior review
- `useUpdateRequest` and `useLiveEvents` use the literals `['events', id]` and `['events']` instead of `eventsQueryKey`.

## Hardening, Parts 4 and 5
- A rejected save restarts the edit form, which loses the typed draft and focus. The same happens when a button disables itself while pending: focus drops to the body.
- Decide whether `POST /requests` and `POST /requests/:id/undo` return 401 for an `Authorization` header, and update the SPEC.md check order.
- Refetch events on a 409 `nothing_to_undo`.
- `HttpEventPublisher` and `HttpWorkflowDelivery`: call `response.body?.cancel()`, so Node frees the connection.
- Require `undoes` on `request.undone` in the history, web and realtime event schemas, changing all three together.
- Add a ping and pong heartbeat to `realtime` to close dead WebSocket connections.
- A request that `workflow` rejects permanently (a 4xx) is retried every 5 s and blocks the `history` outbox queue. Park it after a number of attempts, and log every failure.
- `history` and `realtime` should check that `WEB_ORIGIN` is an origin, as `workflow` now does.
- Review nits: a test that `HttpRunsClient` calls `fetch` with no options. Test IDs T-5.23, T-5.50 and T-5.51 are used at the wrong level. Token length counts UTF-16 units in `history` and code points in `workflow`.
- `DraftService` depends on the concrete `TrackerService`, so `append` is public. The draft startup check is O(drafts x events).
- Starlette `TestClient` warns that `httpx` is deprecated in favour of `httpx2`. Revisit if `httpx2` is added to the spec.
- CI: pin the actions in `ci.yml` and `pages.yml` by commit SHA, not version tag. The `layout-screenshots` upload runs on `!cancelled()` with `if-no-files-found: error`, so when the tests fail before they save a screenshot it adds a second failure.
- e2e: T-4.43 does not assert that the temp directory is removed after the last test (`System.stop()` removes it). Split `workflow-down.spec.ts` with `test.step`, one step each for F-4.9, F-4.10 and F-4.11. Its `Unassigned` assertion runs right after the create, so it passes before any assignment could show.
- Extract one shared append-only JSONL store: `JsonlDraftStore` repeats `JsonlEventStore`. The event store `open` takes `size` from `Buffer.byteLength` of the decoded text, and invalid UTF-8 decodes to 3-byte U+FFFD, so the size can differ from the file and a failed write is cut back at the wrong place. Read the size from the file system. The draft store measures bytes, so its logged byte count is wrong when a truncated line splits a multi-byte character, which predates Part 5. A store that cannot write gives a plain `Error` that `apiError.ts` logs as unexpected. `JsonlEventStore` also imports `eventLogUnavailable` from `routes/apiError`, so a repository depends on a route module.
- `HttpClient` has no timeout. `HttpHealthClient` has one: consider `AbortSignal.timeout(2000)` instead of an `AbortController` and `setTimeout`. Fake timers may not advance it, so T-4.59 and T-4.60 would need another way.
