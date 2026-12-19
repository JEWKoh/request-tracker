# request-tracker

An internal request tracker with change history and undo, built with Next.js, TypeScript and Node using spec-driven development and TDD. Part 1 (the MVP), Part 2 (live updates) and Part 3 (automation) are built. Later parts are planned and not started.

**Demo:** https://jewkoh.github.io/request-tracker/

The demo runs entirely in your browser. There is no server behind it, and your requests are saved in your browser's `localStorage` only. Clearing site data removes them. Tabs of the demo in the same browser show each other's changes without a refresh. The demo also simulates `workflow` in the browser.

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
- `realtime` accepts events only from `history`, which proves who it is with a shared token. For WebSocket connections it checks the `Origin` header against `WEB_ORIGIN`, which stops other websites from listening. The check does not authenticate clients, because a program outside a browser can send any `Origin`. That is acceptable because `/ws` is receive-only and carries the same data as `GET /requests`.
- A screen reader announces an applied live change politely, for example "Bob updated a request." It names the person and never reads out the request title.
- In demo mode, tabs of the demo in one browser sync through a `BroadcastChannel`, and a tab no longer overwrites changes that another tab saved.

Part 3 adds automation:

- A new high priority request is assigned to `on-call` with no user action. `history` sends each new request to `workflow`, and `workflow` asks `history` to set the assignee. The change is recorded as an event by `workflow`, so it shows in the history panel and Undo can reverse it. If someone assigned the request first, or changed its priority, `workflow` leaves it alone.
- `workflow` keeps a run for each new request. A run goes from pending to running to succeeded or failed. It retries a failed call up to 3 attempts in total, waiting 1 second and then 2 seconds, and it stores runs in SQLite so an unfinished run continues after a restart.
- Each request shows its run as text, for example "Automation: running". `web` reads the runs from `workflow` every 2 seconds while a run is pending or running. For a request that has no run yet it asks for up to 30 seconds, then stops and shows nothing for that request.
- If `workflow` cannot be reached, or its answer is not valid, `web` shows "Run status unavailable" and no run status, and keeps reading and writing through `history`. It tries again with a growing wait, never more than 30 seconds, and the message goes away after the first answer that works.
- `workflow` accepts new requests only from `history`, which proves who it is with a shared token. `history` accepts a write from `workflow` only if it carries the other shared token, and only to set `on-call` on a high priority request that is unassigned. `GET /runs` is read only and needs no token. Its CORS setting allows only `WEB_ORIGIN`, and `web` never holds a token.
- In demo mode the browser simulates `workflow`. Each new request gets a run in memory that becomes running after 1 second and succeeded after 2 seconds. A high priority, unassigned request is assigned to `on-call` by `workflow` just before its run succeeds. The simulation never fails a run.
- Responsive layout and form validation

It has these packages:

| Package | What it is | Port |
|---|---|---|
| `services/history` | Node, Express and TypeScript. Stores every change as an event in an append-only file, and works out current state from those events. Owns undo. After saving an event it sends it to `realtime`. | 3001 |
| `services/realtime` | Node, TypeScript and `ws`. Receives each saved event from `history` and pushes it to open browsers over a WebSocket. Stores nothing. | 3002 |
| `services/workflow` | Python, FastAPI and Uvicorn. Receives each new request's event, and asks `history` to assign a high priority request to `on-call`. Stores its runs in SQLite. | 8000 |
| `web` | Next.js (App Router), React and TypeScript. A single page that talks to `history`, or to a simulated `history` in demo mode. | 3000 |

## Run it locally

You need Node.js 24 and Python 3.11 or later.

```bash
npm install

# workflow has its own Python virtual environment.
cd services/workflow
python3 -m venv .venv
.venv/bin/pip install -r requirements-dev.txt
cd ../..

# Each package has its own .env.example. Copy each one to .env.
cp services/history/.env.example services/history/.env
cp services/realtime/.env.example services/realtime/.env
cp services/workflow/.env.example services/workflow/.env
cp web/.env.example web/.env
```

`web` needs `NEXT_PUBLIC_HISTORY_URL`, `NEXT_PUBLIC_REALTIME_URL` and `NEXT_PUBLIC_WORKFLOW_URL` unless it runs in demo mode. If you copied `web/.env.example` before Part 3, add `NEXT_PUBLIC_WORKFLOW_URL` to your `web/.env`.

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

The example files hold a placeholder, and a service will not start with it. Each token must be at least 32 ASCII characters and different from the other two. Make a new value for each one, for example with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. Never commit a `.env` file.

Start the packages in separate terminals:

```bash
npm run dev -w history    # http://127.0.0.1:3001
npm run dev -w realtime   # http://127.0.0.1:3002
npm run dev -w web        # http://localhost:3000

cd services/workflow
PYTHONPATH=src .venv/bin/python -m workflow   # http://127.0.0.1:8000
```

The `workflow` start command is for macOS and Linux. `workflow` reads `services/workflow/.env`. A variable that is already set in the environment wins over the file. It stores its runs in `services/workflow/data/runs.sqlite3`, which Git ignores.

Saving still works when `realtime` is not running. `history` saves first, then tries to send the event to `realtime` without waiting, and writes a warning to its log if that fails.

Saving also works when `workflow` is not running. `history` keeps each new request in an outbox and sends it to `workflow` after responding, retrying every 5 seconds until `workflow` accepts it. When `workflow` starts again, `history` sends the waiting requests in order, and a high priority request created while it was stopped is assigned to `on-call` within about 5 seconds, unless `workflow` rejects an earlier waiting event (see Known limitations). Waiting requests are also sent after `history` restarts.

The first time `history` starts with this outbox, it sends every request already in its event log to `workflow`. Older requests that are still high priority and unassigned are then assigned to `on-call`.

Open http://localhost:3000. Use `localhost`, not `127.0.0.1`: `history` only accepts requests from the origin in `WEB_ORIGIN`, which the example file sets to `http://localhost:3000`.

`history` saves its data in `services/history/data/`, which Git ignores. `events.jsonl` holds the requests and their changes, and `delivered.jsonl` records which requests `workflow` has accepted. Delete both files to start again with no requests.

To run the checks:

```bash
npm run typecheck --workspaces
npm test --workspaces
cd services/workflow && .venv/bin/pytest
```

### Demo mode locally

`NEXT_PUBLIC_DEMO=true` makes `web` use its browser-only `DemoClient` and a simulated `workflow`, and show a banner. `history` and `workflow` are not needed. The demo is built with `basePath` set to `/request-tracker`, so it is served under that path.

```bash
NEXT_PUBLIC_DEMO=true npm run dev -w web   # http://localhost:3000/request-tracker
```

## How the demo is published

Every build of `web` is a static export. A GitHub Actions workflow (`.github/workflows/pages.yml`) builds it with `NEXT_PUBLIC_DEMO=true` and deploys it to GitHub Pages when a commit lands on `main`. In the repository settings, the Pages source must be set to "GitHub Actions".

## Planned

These are not built yet. The full plan is in [`SPEC.md`](SPEC.md).

- **Part 4, hardening:** integration tests, end-to-end tests and a status bar showing each service up or down.
- **Part 5, optional:** draft branches with conflict resolution.

## Known limitations

- **There is no user login.** Anyone who can reach `history` can act as Alice or Bob.
- **There is no TLS.** Everything is meant to run on one machine.
- Both are required before any real deployment. Do not expose `history` to a network you do not control.
- **Demo mode gives no security guarantees.** It runs in the browser, and its data can be read and changed by anyone using that browser.
- Demo data belongs to one browser. It is not shared between browsers or devices. If the browser refuses to save, the demo keeps working in memory, shows a notice, and loses the changes on refresh.
- Demo runs are kept in memory only. After a refresh, earlier requests have no run and show no run status, and a run that was still going is lost.
- Other demo tabs do not show run status. Only the tab where a request was created has its run. The other tabs still show the `on-call` assignment.
- `history` sends waiting events to `workflow` one at a time, in order. If `workflow` keeps rejecting one event, `history` retries that event every 5 seconds and sends no later event until it is fixed. High priority requests created after it are not assigned to `on-call`, and `history` logs only the first failure.
- `GET /runs` needs no token, so anyone who can reach `workflow` can read every run. A run holds ids and a status, and the same requests can be read from `history`.
- Live updates are best effort. `realtime` stores nothing and does not replay events. A window that missed an event fetches the current state from `history`, which is the source of truth.
- `realtime` has no rate limit. Its token check and body size limit are the only protection on `POST /publish`.
- If two live updates in a row have the same text, such as two updates by Bob, some screen readers announce it only once.
- Demo tabs share `localStorage`, and browsers do not lock it. Two tabs saving in the same few milliseconds can still lose one change.
- There are no filters, search or sorting.
- Accessibility was considered (keyboard use, labelled inputs, text as well as colour, a layout that fits 375 px), but it has not been audited. This project does not claim WCAG compliance.

## How it is built

The work follows [`SPEC.md`](SPEC.md). Each part has requirements, a design and a task list in `.kiro/specs/`, and the code is written test first. [`PROGRESS.md`](PROGRESS.md) records where the work stopped.

## Licence

MIT. See [`LICENSE`](LICENSE).
