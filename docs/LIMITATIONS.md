# Known limitations

- **There is no user login.** Anyone who can reach `history` can act as Alice or Bob.
- **There is no TLS or mTLS.** Everything is meant to run on one machine.
- Both are required before any real deployment. Do not expose `history` to a network you do not control.
- **Demo mode gives no security guarantees.** It runs in the browser, and its data can be read and changed by anyone using that browser.
- Demo data belongs to one browser. It is not shared between browsers or devices. If the browser refuses to save, the demo keeps working in memory, shows a notice, and loses the changes on refresh.
- Demo runs are kept in memory only. After a refresh, earlier requests have no run and show no run status, and a run that was still going is lost.
- Other demo tabs do not show run status. Only the tab where a request was created has its run. The other tabs still show the `on-call` assignment.
- `history` sends waiting events to `workflow` one at a time, in order. If `workflow` is unreachable or answers 5xx, `history` retries the first waiting event every 5 seconds and sends no later event until it gets through, so high priority requests created after it are not assigned to `on-call` meanwhile.
- **A parked event waits for a restart.** If `workflow` answers an event with a 4xx status 5 times in a row, `history` parks it, so later events are delivered. A parked high priority request stays unassigned until `history` is restarted, and then it is sent again. `history` logs every failed attempt and the parking, and the parked state is not stored.
- `GET /runs` needs no token, so anyone who can reach `workflow` can read every run. A run holds ids and a status, and the same requests can be read from `history`.
- Live updates are best effort. `realtime` stores nothing and does not replay events. A window that missed an event fetches the current state from `history`, which is the source of truth.
- `realtime` has no rate limit. Its token check and body size limit are the only protection on `POST /publish`.
- If two live updates in a row have the same text, such as two updates by Bob, some screen readers announce it only once.
- Demo tabs share `localStorage`, and browsers do not lock it. Two tabs saving in the same few milliseconds can still lose one change.
- If `history` cannot remove a partly written line after a failed write, it refuses writes until it is restarted.
- **After a reload, the page cannot offer to merge a draft.** `history` has no endpoint that lists drafts, so `web` knows only the drafts that the current page created and forgets them on reload. The draft is still stored, and it can be merged through `POST /drafts/:draftId/merge`.
- **"Current request" means the value at the moment of the merge.** If the live request changes after the conflict screen was shown and before "Complete merge", a field that already has a choice uses the newer live value. A field that became a conflict in that time comes back as a new list of conflicts.
- A merge cannot be told apart from an ordinary edit in the history panel, and a draft cannot be discarded.
- **A merge that failed to save the draft's `merged` record is safe to repeat only until the request changes again.** The merge event is written first, and the draft is marked merged second, so if the second write fails, a second merge finds nothing to apply. That works only if the live request still holds the merged values. If the merge event was undone, or a merged field was edited, before the second merge, it can apply the draft again or report a conflict against the draft's own write.
- There are no filters, search or sorting.
- **Accessibility has not been audited, and this project does not claim WCAG compliance.** It was built with keyboard use, labelled inputs and text as well as colour in mind, and the automated axe and layout checks above run on four screens. Those checks do not cover every screen state, and no screen reader or manual review has been done.
- The Part 5 draft and merge screens are covered by component tests only. No browser test runs them against the real services, and the axe check does not include the conflict screen.

## Planned

Nothing is planned beyond Part 6. The full plan is in [`SPEC.md`](../SPEC.md).
