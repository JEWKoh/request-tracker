# request-tracker

An internal request tracker with change history and undo, built with Next.js, TypeScript and Node using spec-driven development and TDD. Part 1 (the MVP) and Part 2 (live updates) are built. Later parts are planned and not started.

**Demo:** https://jewkoh.github.io/request-tracker/

The demo runs entirely in your browser. There is no server behind it, and your requests are saved in your browser's `localStorage` only. Clearing site data removes them. Tabs of the demo in the same browser show each other's changes without a refresh.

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

`history` will not start without `REALTIME_URL` and `HISTORY_TO_REALTIME_TOKEN`, and `realtime` will not start without `HISTORY_TO_REALTIME_TOKEN` and `WEB_ORIGIN`. The token must be the same long random value in `services/history/.env` and `services/realtime/.env`. The example files hold a placeholder, so replace it in both, for example with the output of `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. Never commit a `.env` file.

`workflow` will not start without `WEB_ORIGIN`, `HISTORY_URL`, `HISTORY_TO_WORKFLOW_TOKEN` and `WORKFLOW_TO_HISTORY_TOKEN`. Each token must be a long random value, at least 32 characters and not the placeholder, and the two must differ. `WORKFLOW_TO_HISTORY_TOKEN` must be the same value in `services/workflow/.env` and `services/history/.env`.

Start the packages in separate terminals:

```bash
npm run dev -w history    # http://127.0.0.1:3001
npm run dev -w realtime   # http://127.0.0.1:3002
npm run dev -w web        # http://localhost:3000

cd services/workflow
PYTHONPATH=src .venv/bin/python -m workflow   # http://127.0.0.1:8000
```

`workflow` reads `services/workflow/.env`. A variable that is already set in the environment wins over the file. It stores its runs in `services/workflow/data/runs.sqlite3`, which Git ignores.

Saving still works when `realtime` is not running. `history` saves first, then tries to send the event to `realtime` without waiting, and writes a warning to its log if that fails.

Open http://localhost:3000. Use `localhost`, not `127.0.0.1`: `history` only accepts requests from the origin in `WEB_ORIGIN`, which the example file sets to `http://localhost:3000`.

`history` saves its data in `services/history/data/events.jsonl`, which Git ignores. Delete that file to start again with no requests.

To run the checks:

```bash
npm run typecheck --workspaces
npm test --workspaces
cd services/workflow && .venv/bin/pytest
```

### Demo mode locally

`NEXT_PUBLIC_DEMO=true` makes `web` use its browser-only `DemoClient` and show a banner. `history` is not needed. The demo is built with `basePath` set to `/request-tracker`, so it is served under that path.

```bash
NEXT_PUBLIC_DEMO=true npm run dev -w web   # http://localhost:3000/request-tracker
```

## How the demo is published

Every build of `web` is a static export. A GitHub Actions workflow (`.github/workflows/pages.yml`) builds it with `NEXT_PUBLIC_DEMO=true` and deploys it to GitHub Pages when a commit lands on `main`. In the repository settings, the Pages source must be set to "GitHub Actions".

## Planned

These are not built yet. The full plan is in [`SPEC.md`](SPEC.md).

- **Part 3, automation:** a `workflow` service (Python, FastAPI) that assigns new high priority requests to `on-call`.
- **Part 4, hardening:** integration tests, end-to-end tests and a status bar showing each service up or down.
- **Part 5, optional:** draft branches with conflict resolution.

## Known limitations

- **There is no user login.** Anyone who can reach `history` can act as Alice or Bob.
- **There is no TLS.** Everything is meant to run on one machine.
- Both are required before any real deployment. Do not expose `history` to a network you do not control.
- **Demo mode gives no security guarantees.** It runs in the browser, and its data can be read and changed by anyone using that browser.
- Demo data belongs to one browser. It is not shared between browsers or devices. If the browser refuses to save, the demo keeps working in memory, shows a notice, and loses the changes on refresh.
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
