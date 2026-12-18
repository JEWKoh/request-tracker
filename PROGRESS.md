# Progress

- Last completed task: the three Required senior-review findings (R1, R2, R3). Task 1.19 (README) was the last numbered task.
- Current batch: B6 review fixes, branch `b6-review-fixes`
- Next: wait for the review fixes pull request to be merged. Part 1 completion checks start only after that, when the user asks.
- Open problems: none
- Fixed: R1 history returns 400 for 4xx Express and body-parser errors (T-1.108 to T-1.110). R2 Undo is disabled while pending (T-1.111). R3 the edit form restarts its draft when the request's values in the list change (F-1.26, F-1.27).

## For the senior review
- `useUpdateRequest` uses the literal `['events', id]` instead of `eventsQueryKey`.
- `.github/workflows/pages.yml` pins actions by version tag, not commit SHA.
