# request-tracker

An internal request tracker with change history and undo, built with Next.js, TypeScript, Node and Python using spec-driven development and TDD. Parts 1 to 5 are built: the MVP, live updates, automation, UI polish, hardening, and drafts with conflict resolution (Part 5, optional). The reviews, coverage and audits for Parts 4 and 5 are done. The user checks F-2.13 (Part 2), F-3.13 (Part 3), F-4a.9 and F-4a.10 (Part 4a) are still open. The requirements, design and tasks of Part 5 live in `.kiro/specs/part-5-branch-merge/`.

**Demo:** https://jewkoh.github.io/request-tracker/

The demo runs entirely in your browser. There is no server behind it, and your requests are saved in your browser's `localStorage` only. Clearing site data removes them. Tabs of the demo in the same browser show each other's changes without a refresh. The demo also simulates `workflow` in the browser, and it has no status bar because no service runs.

## Architecture

Four processes. Each has its own port, its own dependencies and its own data, and none imports code from another.

```
                     web (Next.js static build, :3000)
           REST     /         ^          \   REST
   read + write    /          | WebSocket \   run status, health
                  v           |            v
         history :3001 --> realtime :3002   workflow :8000
           |      POST /publish                ^   |
           |                                   |   |
           +-------- POST /events -------------+   |
           ^                                       |
           +---------- PATCH /requests/:id --------+
```

| Package | What it is | Port |
|---|---|---|
| `services/history` | Node, Express and TypeScript. Stores every change as an event in an append-only file, and works out current state from those events. Owns undo. After saving an event it sends it to `realtime`, and sends each new request to `workflow` through an outbox, a queue of new requests that `workflow` has not accepted yet, which `history` sends in order and retries until `workflow` accepts each one. | 3001 |
| `services/realtime` | Node, TypeScript and `ws`. Receives each saved event from `history` and pushes it to open browsers over a WebSocket. Stores nothing. | 3002 |
| `services/workflow` | Python, FastAPI and Uvicorn. Receives each new request's event, and asks `history` to assign a high priority request to `on-call`. Stores its runs in SQLite. | 8000 |
| `web` | Next.js (App Router, static export), React and TypeScript. A single page that talks to the three services, or to a simulated `history` and `workflow` in demo mode. `npm run dev` serves it on 3000. | 3000 |

Only `history` changes request state. If `realtime` or `workflow` is down, saving in `history` still works.

## Zero trust model

No caller is trusted because of where it is. Running on localhost, being one of these services or sending the right `Origin` header grants nothing. Each receiver checks for itself.

| Endpoint | Allowed caller | How it is checked |
|---|---|---|
| `history` reads and user writes | Browser | Validation, an allowlist of actors (`Alice`, `Bob`), a rate limit of 60 writes per minute per IP |
| `history` `PATCH /requests/:id` as `workflow` | `workflow` only | `WORKFLOW_TO_HISTORY_TOKEN` |
| `realtime` `POST /publish` | `history` only | `HISTORY_TO_REALTIME_TOKEN` |
| `workflow` `POST /events` | `history` only | `HISTORY_TO_WORKFLOW_TOKEN` |
| `realtime` `/ws` | Browser | `Origin` check against `WEB_ORIGIN`. Receive only: messages from clients are dropped |
| `workflow` `GET /runs` | Browser | Read only, no token |
| `GET /health` on `history`, `realtime` and `workflow` | Anyone | Returns only `{ "status": "ok" }` |

- **One token per direction.** There are three tokens, and a token for one link is useless on any other. A service holds only the tokens it needs.
- **Least privilege.** With the `workflow` token the only allowed write is setting the assignee to `on-call` on a request that is currently high priority and unassigned. Any other field gets 403. If the request is no longer high priority or is already assigned, `history` answers 409 and `workflow` treats that as done.
- **The server decides the actor for services.** Events written with the `workflow` token are recorded as `workflow`. A browser can send only `Alice` or `Bob`.
- **Validation on receipt.** Every service validates every request body, and `web` validates API responses, WebSocket messages and `localStorage` before it uses them. `history` also checks each line of its event log when it starts.
- **Fail closed.** A service refuses to start if a required setting is missing or invalid. Tokens are compared in constant time, a missing or wrong token gets 401, and there is no bypass flag.
- **Tokens live in environment variables.** They are not in Git, in logs, in error messages or in any `NEXT_PUBLIC_` variable. The browser never holds one. The tests generate their own tokens for each run.
- **No service follows redirects** when it calls another service, so a token cannot be sent to another address. A redirect makes the call fail.

## What is built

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
- The new `history` endpoints are `POST /requests/:id/drafts`, `PATCH /drafts/:draftId` and `POST /drafts/:draftId/merge`. They follow the same checks as the other writes: rate limit, actor allowlist, strict bodies, a 10 KB limit, and 401 for an `Authorization` header that is not the `workflow` token. The `workflow` token gets 403 on all three. `web` validates every draft and conflict response with zod.

## Run it locally

You need Node.js 24 and Python 3.11 or later.

### Set up workflow (Python)

`workflow` has its own Python virtual environment. `npm run dev` needs it. If it is missing, the `workflow` process prints `workflow: services/workflow/.venv is missing. Do the workflow setup step in the README first.` and exits 1.

```bash
cd services/workflow
python3 -m venv .venv
.venv/bin/pip install -r requirements-dev.txt
cd ../..
```

### Install and configure

```bash
npm install

# Each package has its own .env.example. Copy each one to .env.
cp services/history/.env.example services/history/.env
cp services/realtime/.env.example services/realtime/.env
cp services/workflow/.env.example services/workflow/.env
cp web/.env.example web/.env
```

`web` needs `NEXT_PUBLIC_HISTORY_URL`, `NEXT_PUBLIC_REALTIME_URL` and `NEXT_PUBLIC_WORKFLOW_URL` unless it runs in demo mode.

Each service checks its settings at startup and refuses to start if one is missing or invalid:

- `history` needs `WEB_ORIGIN`, `REALTIME_URL`, `WORKFLOW_URL`, `HISTORY_TO_REALTIME_TOKEN`, `HISTORY_TO_WORKFLOW_TOKEN` and `WORKFLOW_TO_HISTORY_TOKEN`.
- `realtime` needs `WEB_ORIGIN` and `HISTORY_TO_REALTIME_TOKEN`.
- `workflow` needs `WEB_ORIGIN`, `HISTORY_URL`, `HISTORY_TO_WORKFLOW_TOKEN` and `WORKFLOW_TO_HISTORY_TOKEN`.

There are three tokens, one for each link between services. Each token must have the same value in the two `.env` files that share it:

| Token | Files |
|---|---|
| `HISTORY_TO_REALTIME_TOKEN` | `services/history/.env` and `services/realtime/.env` |
| `HISTORY_TO_WORKFLOW_TOKEN` | `services/history/.env` and `services/workflow/.env` |
| `WORKFLOW_TO_HISTORY_TOKEN` | `services/history/.env` and `services/workflow/.env` |

The example files hold a placeholder, and a service will not start with it. Each token should be ASCII, at least 32 characters long, and different from the other two. The services check the length and that the three differ, but not that the characters are ASCII. Make a new value for each one, for example with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. Never commit a `.env` file.

### Start

```bash
npm run dev
```

This runs `history`, `realtime`, `workflow` and `web` together, with each one's output marked by its name. Press Ctrl-C to stop all four. If one process exits, the others keep running. Open http://localhost:3000. Use `localhost`, not `127.0.0.1`: the services only accept requests from the origin in `WEB_ORIGIN`, which the example files set to `http://localhost:3000`. The status bar should show all three services as up.

To stop or restart one service, run the four in separate terminals instead:

```bash
npm run dev -w history    # http://127.0.0.1:3001
npm run dev -w realtime   # http://127.0.0.1:3002
npm run dev -w web        # http://localhost:3000
```

`workflow` is not an npm workspace, so start it from its own directory:

```bash
cd services/workflow
PYTHONPATH=src .venv/bin/python -m workflow   # http://127.0.0.1:8000
```

The `workflow` start command is for macOS and Linux. `workflow` reads `services/workflow/.env`. A variable that is already set in the environment wins over the file.

To use another data directory, pass `--data-dir` with an absolute path to a directory that exists, for example `npm run dev -w history -- --data-dir /tmp/tracker-data` or, from `services/workflow`, `PYTHONPATH=src .venv/bin/python -m workflow --data-dir /tmp/tracker-data`. `history` then uses `events.jsonl`, `delivered.jsonl` and `drafts.jsonl` in it, and `workflow` uses `runs.sqlite3`. A relative path, a missing directory or an unknown argument stops the start with exit code 1.

Saving still works when `realtime` is not running. `history` saves first, then tries to send the event to `realtime` without waiting, and writes a warning to its log if that fails.

Saving also works when `workflow` is not running. `history` keeps each new request in an outbox and sends it to `workflow` after responding, retrying every 5 seconds until `workflow` accepts it. When `workflow` starts again, `history` sends the waiting requests in order, and a high priority request created while it was stopped is assigned to `on-call` within about 5 seconds, unless `workflow` rejects an earlier waiting event (see Known limitations). Waiting requests are also sent after `history` restarts.

The first time `history` starts with this outbox, it sends every request already in its event log to `workflow`. Older requests that are still high priority and unassigned are then assigned to `on-call`.

By default `history` saves its data in `services/history/data/`, and `workflow` in `services/workflow/data/runs.sqlite3`. Git ignores both. `events.jsonl` holds the requests and their changes, `delivered.jsonl` records which requests `workflow` has accepted, and `drafts.jsonl` holds the drafts and records of their merges. `history` checks each line of `drafts.jsonl` when it starts, as it does for `events.jsonl`, and it stops if a draft refers to a request or an event that is not in the event log. To start again with no requests, stop the services and delete these files, and also delete `workflow`'s `runs.sqlite3`. Delete `drafts.jsonl` together with `events.jsonl`, because `history` will not start with a draft whose request is gone. If you delete only the `history` files, `workflow` keeps its runs for requests that no longer exist.

### Demo mode locally

`NEXT_PUBLIC_DEMO=true` makes `web` use its browser-only `DemoClient` and a simulated `workflow`, and show a banner. The services are not needed. The demo is built with `basePath` set to `/request-tracker`, so it is served under that path.

```bash
NEXT_PUBLIC_DEMO=true npm run dev -w web   # http://localhost:3000/request-tracker
```

## Tests

| Kind | Command | Where it runs |
|---|---|---|
| Type check | `npm run typecheck --workspaces --if-present` | Locally and in CI |
| Unit and component tests for `history`, `realtime` and `web` | `npm test --workspaces --if-present` | Locally and in CI |
| Unit and API tests for `workflow` | `.venv/bin/pytest`, run in `services/workflow` | Locally and in CI |
| Integration tests | `npm run test:integration -w tests` | Locally and in GitHub Actions |
| End-to-end tests | `npm run build:e2e -w tests`, then `npm run test:e2e -w tests` | GitHub Actions |

- **Integration tests** start the real `history`, `realtime` and `workflow` processes with tokens generated for the run and a temporary data directory, and talk to them over HTTP and WebSocket. They check that an event reaches the WebSocket, that a high priority request is assigned to `on-call`, that a request created while `workflow` is stopped is processed after it restarts, that every internal endpoint rejects a missing, wrong or other service's token, and that each service exits with code 1 when its port is taken. They need `services/workflow/.venv`, and they fail at once if something already uses port 3001, 3002 or 8000, such as `npm run dev`. A `.env` file in `services/workflow` cannot replace their tokens, and they never touch your data directories.
- **End-to-end tests** use Playwright with Chromium against the static build of `web` and the three real services, with no mocks. They cover create, edit, history and undo; a change in one browser window appearing in another; a high priority request assigning itself; and the app with `workflow` stopped and then restarted. The `e2e` job in `.github/workflows/ci.yml` runs them on every pull request to `main`, drafts included, in parallel with the `test` job. The job also runs `next build`, so a build that fails fails the job. The commands above are the ones the job runs after it installs the browser with `npx playwright install --with-deps --only-shell chromium` in `tests`. Playwright has only been run in GitHub Actions, never on a local machine. A local attempt needs the following, and none of it has been tried:
  - `services/workflow/.venv`, set up as above.
  - Ports 3000, 3001, 3002 and 8000 free, so stop `npm run dev` first. The tests start the services and a static file server on them.
  - `web` rebuilt with `npm run build:e2e -w tests` after every change to its code, because the tests serve the build in `web/out` and do not rebuild it.
  - Root rights on Linux for `npx playwright install --with-deps`, which installs system packages. Without root, run it without `--with-deps` and install those packages yourself.
- **Automated accessibility checks** run axe (`@axe-core/playwright`) with the WCAG 2.0 to 2.2 A and AA rule tags on four screens: the request list, the create form with an error, a selected request, and the edit form with an error. They fail on any violation. Axe finds only some faults, so passing is not proof of WCAG compliance.
- **Layout check.** At 320, 768 and 1280 px wide the same four screens are checked for horizontal scrolling. The job saves one full-page screenshot per width and uploads them as the `layout-screenshots` artifact, which GitHub keeps for 3 days. The check measures overflow only. Whether the layout looks right is for a person to judge from the screenshots.

## How the demo is published

Every build of `web` is a static export. A GitHub Actions workflow (`.github/workflows/pages.yml`) builds it with `NEXT_PUBLIC_DEMO=true` and deploys it to GitHub Pages when a commit lands on `main`. In the repository settings, the Pages source must be set to "GitHub Actions".

## Planned

Nothing is planned beyond Part 5. The full plan is in [`SPEC.md`](SPEC.md).

## Known limitations

- **There is no user login.** Anyone who can reach `history` can act as Alice or Bob.
- **There is no TLS or mTLS.** Everything is meant to run on one machine.
- Both are required before any real deployment. Do not expose `history` to a network you do not control.
- **Demo mode gives no security guarantees.** It runs in the browser, and its data can be read and changed by anyone using that browser.
- **Integration tests run in CI.** The `e2e` job runs them in one step before the Playwright step, so they never run at the same time as the end-to-end tests. They use the fixed ports 3001, 3002 and 8000, so they cannot run beside `npm run dev` or any other process on those ports.
- Demo data belongs to one browser. It is not shared between browsers or devices. If the browser refuses to save, the demo keeps working in memory, shows a notice, and loses the changes on refresh.
- Demo runs are kept in memory only. After a refresh, earlier requests have no run and show no run status, and a run that was still going is lost.
- Other demo tabs do not show run status. Only the tab where a request was created has its run. The other tabs still show the `on-call` assignment.
- `history` sends waiting events to `workflow` one at a time, in order. If `workflow` keeps rejecting one event, `history` retries that event every 5 seconds and sends no later event until it is fixed. High priority requests created after it are not assigned to `on-call`, and `history` logs only the first failure.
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

## How it is built

The work follows [`SPEC.md`](SPEC.md). Each part has requirements, a design and a task list in `.kiro/specs/`, and the code is written test first. [`PROGRESS.md`](PROGRESS.md) records where the work stopped. In those files, `F-` IDs are functional scenarios and `T-` IDs are technical tests, listed in the tables of sections 3 and 4 of each part's `design.md` (for example `.kiro/specs/part-4-hardening/design.md`), and `B` IDs such as B13 are batches of tasks, listed in section 2.21 of that file.

## Licence

MIT. See [`LICENSE`](LICENSE).
