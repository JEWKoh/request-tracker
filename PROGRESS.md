# Progress

- Last completed task: the three Required senior-review findings (R1, R2, R3). Task 1.19 (README) was the last numbered task.
- Current batch: B6 review fixes, branch `b6-review-fixes`
- Next: wait for the review fixes pull request to be merged. Part 1 completion checks start only after that, when the user asks.
- Open problems: none
- Fixed: R1 history returns 400 for 4xx Express and body-parser errors (T-1.108 to T-1.110). R2 Undo is disabled while pending (T-1.111). R3 the edit form restarts its draft when the request's values in the list change (F-1.26, F-1.27).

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
