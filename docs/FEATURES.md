# What is built

Part 1 is a tracker you can use on its own:

- Create a request with a title and a priority (low, normal, high). It starts as open and unassigned.
- Edit a request's title, priority, status and assignee. The list updates straight away and rolls back if the change is rejected.
- See each request's history: who changed what, and when.
- Undo the last change to a request. Repeated undos step back through earlier changes.
- Switch between "Viewing as: Alice" and "Viewing as: Bob". This sets who is recorded for your changes, and it resets on refresh.

Part 2 adds live updates:

- A change made in one window appears in another without a refresh. `history` sends each saved event to `realtime`, which pushes it to every open window over a WebSocket. A window applies an event only if it is the next one it expects. If it missed one, or has just reconnected, it fetches the current state from `history` instead.
- If the connection to `realtime` drops, the window tries to reconnect, waiting longer after each failed attempt, and fetches the current state once it is back.
- `realtime` accepts events only from `history`. For WebSocket connections it checks the `Origin` header against `WEB_ORIGIN`, which stops other websites from listening. The check does not authenticate clients, because a program outside a browser can send any `Origin`. That is acceptable because `/ws` is receive-only and carries the same data as `GET /requests`.
- A screen reader announces an applied live change politely, for example "Bob updated a request." It names the person and never reads out the request title.
- In demo mode, tabs of the demo in one browser sync through a `BroadcastChannel`, and a tab no longer overwrites changes that another tab saved.

Part 3 adds automation:

- A new high priority request is assigned to `on-call` with no user action. The change is recorded as an event by `workflow`, so it shows in the history panel and Undo can reverse it. If someone assigned the request first, or changed its priority, `workflow` leaves it alone.
- `workflow` keeps a run for each new request. A run goes from pending to running to succeeded or failed. It retries a failed call up to 3 attempts in total, waiting 1 second and then 2 seconds, and it stores runs in SQLite so an unfinished run continues after a restart.
- Each request shows its run as text, for example "Automation: running". `web` reads the runs from `workflow` every 2 seconds while a run is pending or running. For a request that has no run yet it asks for up to 30 seconds, then stops and shows nothing for that request.
- If `workflow` cannot be reached, or its answer is not valid, `web` shows "Run status unavailable" and no run status, and keeps reading and writing through `history`. It tries again with a growing wait, never more than 30 seconds, and the message goes away after the first answer that works.
- In demo mode the browser simulates `workflow`. Each new request gets a run in memory that becomes running after 1 second and succeeded after 2 seconds. A high priority, unassigned request is assigned to `on-call` just before its run succeeds. The simulation never fails a run.

Part 4a polishes the interface:

- The title field has a hint, a character count once the title is long, and an error message that shows after a submit attempt, or after the field loses focus once you have typed in it. The same checks apply in the create and edit forms.
- After a successful create the form clears, focus returns to the title and "Request created." is announced.
- The edit form has an assignee choice: Unassigned, Alice, Bob, Carol, Dan, Erin or `on-call`.
- The list shows a loading message, an empty-list message, and an error with a Retry button.
- The page uses one layout from 768 px wide and a single column below that. Buttons and fields are at least 44 px high, and priority, status and run status always show as text.

Part 4 hardens the system:

- `npm run dev` starts all four processes.
- A status bar shows `history`, `realtime` and `workflow` as `up`, `down` or `checking`, as text. `web` asks `GET /health` of `history` and `workflow` every 5 seconds, and shows `realtime` from the state of its WebSocket. A health request that gets no answer within 2 seconds is aborted and the service shows as `down`, so a service that hangs does not keep showing its last state. A service that is down does not stop the rest of the page.
- `history` and `workflow` accept `--data-dir <absolute path to an existing directory>`, so a test run can use clean data. Without it they use their default files.
- `history`, `realtime` and `workflow` print why they cannot start and exit with code 1 when their port is taken.
- If `history` fails to write an event, it removes the partly written line. If that also fails, it refuses further writes until it is restarted, and reads keep working. When it starts it checks each line of the event log. It removes a truncated last line and logs a warning, and it stops with the line number if any other line is corrupt.
- Integration tests, end-to-end tests and automated accessibility checks, described under Tests.

Part 5 adds draft branches. It is optional, and it is not in demo mode:

- Each event in a request's history has a "Create draft" button. It starts a draft, a copy of the request's title, priority, status and assignee as they were right after that event. The draft is stored in `history` and the live request does not change. A request can have several drafts. The app has no control to edit a draft. The `history` API accepts edits to one (`PATCH /drafts/:draftId`), with the same rules as `PATCH /requests/:id`.
- A "Drafts" section under the history lists the drafts that this page created for the selected request. "Merge draft" applies a draft to the live request. A field that only the draft changed takes the draft's value, and a field that only the live request changed keeps its value. The merge is recorded as one ordinary update by the person chosen in "Viewing as", so it shows in the history, other windows receive it live, and Undo reverses it. A merge with nothing to apply adds no event and the app says "Nothing to merge."
- If the draft and the live request changed the same field to different values, `history` refuses the merge with a 409 `conflict` that lists those fields. The page then shows "Resolve conflicts" with one choice per field, "My draft" or "Current request", as text. "Complete merge" stays disabled until every field has a choice. "Cancel" leaves nothing changed. If the request changed again in the meantime, the screen shows the new list and clears the choices.
- Nothing is optimistic. The buttons are disabled while `history` answers, and the request list changes only after the answer. While a conflict screen is open or a merge call is pending, the "Merge draft" button of every draft is disabled. A merged draft cannot be merged or edited again.
- The new `history` endpoints are `POST /requests/:id/drafts`, `PATCH /drafts/:draftId` and `POST /drafts/:draftId/merge`. They follow the same checks as the other writes: rate limit, actor allowlist, strict bodies, a 10 KB limit, and 401 for an `Authorization` header that is not the `workflow` token (the same rule as `POST /requests` and `POST /requests/:id/undo`). The `workflow` token gets 403 on all three. `web` validates every draft and conflict response with zod.

Part 6 hardens the system again. It adds no feature:

- A save that `history` rejects keeps the typed values, the error message and the focus in the edit form. A button that disables itself while its call is pending gives focus back to itself when the call ends.
- After a 409 `nothing_to_undo`, the history of the request is fetched again.
- `history` parks an event that `workflow` keeps rejecting with a 4xx status, `realtime` closes connections that stop answering a ping, and `WEB_ORIGIN` must be an origin. See [OPERATIONS.md](OPERATIONS.md).
