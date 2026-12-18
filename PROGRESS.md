# Progress

- Last completed task: 2.4 (origin check, server.ts). Batch B7 is done
- Current batch: B7 realtime service, branch `b7-realtime-service`
- Next: wait for the B7 pull request to be reviewed and merged. Then B8 (task 2.5) when the user asks.
- Open problems: none

## For the senior review
- `useUpdateRequest` uses the literal `['events', id]` instead of `eventsQueryKey`.
- `.github/workflows/pages.yml` pins actions by version tag, not commit SHA.

## Part 4 hardening
- After a rejected save, the edit form restarts and the user's typed draft is lost. The form also loses focus when it restarts.
- Decide whether `POST /requests` and `POST /requests/:id/undo` should also return 401 for an `Authorization` header, and update the check order wording in SPEC.md.
- `server.ts` logs "listening" when the port is taken. It should log the error and exit 1.
- A failed append can leave a partial line and block the next startup. Truncate back to the last known length on failure.
- On load, check that `seq` runs 1, 2, 3 with no gaps, that each `request.created` has all four fields, that `undoes` appears only on `request.undone`, and the title and assignee lengths.
- Add `next build` to CI on pull requests.
- Refetch events on a 409 `nothing_to_undo`.
- Mention in the README that two demo tabs overwrite each other until task 2.9.
