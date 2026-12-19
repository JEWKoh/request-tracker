# Progress

- Status: Parts 1, 2 and 3 are merged to `main`, and so are the Part 4 documents (#28), the Part 4a section of SPEC.md (#29) with its decisions (#30), the Part 4a documents (#31), B11a (#32) and B11b (#33). Open user checks: F-2.13 (Part 2) and F-3.13 (Part 3). Open problems: none
- Current: B12 (`b12-integration`) is done: 4.1 to 4.6 and H1 to H4 are ticked. Its pull request is open. The 4.6 browser check with `npm run dev` was not run.
- Next: B13, after the B12 pull request is merged and the user asks. No batch is open.

## For the senior review
- `useUpdateRequest` and `useLiveEvents` use the literals `['events', id]` and `['events']` instead of `eventsQueryKey`.
- `.github/workflows/pages.yml` pins actions by version tag, not commit SHA.

## Part 4 hardening
- A rejected save restarts the edit form, which loses the typed draft and focus.
- Decide whether `POST /requests` and `POST /requests/:id/undo` return 401 for an `Authorization` header, and update the SPEC.md check order.
- `server.ts` logs "listening" when the port is taken. It should log the error and exit 1.
- A failed append can leave a partial line that blocks the next startup. Truncate to the last known length on failure. On load, check `seq` is 1, 2, 3 with no gaps, `request.created` has all four fields, `undoes` is only on `request.undone`, and title and assignee lengths.
- Add `next build` to CI on pull requests.
- Refetch events on a 409 `nothing_to_undo`.
- `HttpEventPublisher`: set `redirect: 'error'` on its `fetch`, so a redirect cannot carry the token to another URL. In it and in `HttpWorkflowDelivery`, call `response.body?.cancel()`, so Node frees the connection.
- Require `undoes` on `request.undone` in the history, web and realtime event schemas, changing all three together.
- Add a ping and pong heartbeat to `realtime` to close dead WebSocket connections.
- A request that `workflow` rejects permanently (a 4xx) is retried every 5 s and blocks the `history` outbox queue. Park it after a number of attempts, and log every failure.
- `history` and `realtime` should check that `WEB_ORIGIN` is an origin, as `workflow` now does.
- Review nits: a test that `HttpRunsClient` calls `fetch` with no options. The `/health` exemption in `createApp.ts` matches only `/health`, not `/HEALTH` or `/health/`. Token length counts UTF-16 units in `history` and code points in `workflow`.
- Starlette `TestClient` warns that `httpx` is deprecated in favour of `httpx2`. Revisit if `httpx2` is added to the spec.
