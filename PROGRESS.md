# Progress

- Status: Parts 1 and 2 and B9 (#23) are merged to `main`. The two Part 2 user checks are still open. Open problems: none
- Current: B10 on branch `b10-connect-services`. Tasks 3.5 to 3.7 are done: `history` delivers each new request to `workflow` through a persistent outbox, and `workflow` assigns high priority ones to `on-call`.
- Next: the README for the outbox, the full test run and the B10 pull request. B11 starts only when the user asks.

## For the senior review
- `useUpdateRequest` uses the literal `['events', id]` instead of `eventsQueryKey`.
- `useLiveEvents` uses the literal `['events']` prefix to invalidate all events queries.
- `.github/workflows/pages.yml` pins actions by version tag, not commit SHA.

## Part 4 hardening
- A rejected save restarts the edit form, which loses the typed draft and focus.
- Decide whether `POST /requests` and `POST /requests/:id/undo` return 401 for an `Authorization` header, and update the SPEC.md check order.
- `server.ts` logs "listening" when the port is taken. It should log the error and exit 1.
- A failed append can leave a partial line that blocks the next startup. Truncate to the last known length on failure.
- On load, check `seq` is 1, 2, 3 with no gaps, `request.created` has all four fields, `undoes` is only on `request.undone`, and title and assignee lengths.
- Add `next build` to CI on pull requests.
- Refetch events on a 409 `nothing_to_undo`.
- Set `redirect: 'error'` on the `HttpEventPublisher` `fetch`, so a redirect cannot carry the token to another URL.
- Require `undoes` on `request.undone` in the history, web and realtime event schemas, changing all three together.
- Add a ping and pong heartbeat to `realtime` to close dead WebSocket connections.
- An event that `workflow` always rejects blocks the `history` outbox queue forever, retried every 5 s.
- Starlette `TestClient` warns that `httpx` is deprecated in favour of `httpx2`. Revisit if `httpx2` is added to the spec.
