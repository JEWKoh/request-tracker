# request-tracker

An internal request tracker with change history and undo, built with Next.js, TypeScript, Node and Python using spec-driven development and TDD. Parts 1 to 5 are built: the MVP, live updates, automation, UI polish, hardening, and drafts with conflict resolution (Part 5, optional). The reviews, coverage and audits for Parts 4 and 5 are done. All user checks are ticked. The requirements, design and tasks of Part 5 live in `.kiro/specs/part-5-branch-merge/`.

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

## What it does

- Create a request with a title and a priority, edit it, and see who changed what and when. [More](docs/FEATURES.md)
- Undo the last change to a request, and keep stepping back through earlier changes. [More](docs/FEATURES.md)
- A change made in one window appears in another without a refresh. [More](docs/FEATURES.md)
- A new high priority request is assigned to `on-call` with no user action. [More](docs/FEATURES.md)
- A status bar shows `history`, `realtime` and `workflow` as `up`, `down` or `checking`. [More](docs/FEATURES.md)
- Start a draft from any event in a request's history, and merge it back. Optional, and not in demo mode. [More](docs/FEATURES.md)
- Demo mode runs in the browser with no services. [More](docs/FEATURES.md)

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

Data directories, what happens when `realtime` or `workflow` is not running, the outbox, the default data files and how the demo is published are described in [docs/OPERATIONS.md](docs/OPERATIONS.md).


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

## Planned

Nothing is planned beyond Part 5. The full plan is in [`SPEC.md`](SPEC.md).

## Known limitations

- **There is no user login.** Anyone who can reach `history` can act as Alice or Bob.
- **There is no TLS or mTLS.** Everything is meant to run on one machine.
- Both are required before any real deployment. Do not expose `history` to a network you do not control.
- **Demo mode gives no security guarantees.** It runs in the browser, and its data can be read and changed by anyone using that browser.
- Live updates are best effort. `realtime` stores nothing and does not replay events. A window that missed an event fetches the current state from `history`, which is the source of truth.
- **Accessibility has not been audited, and this project does not claim WCAG compliance.** It was built with keyboard use, labelled inputs and text as well as colour in mind, and the automated axe and layout checks above run on four screens. Those checks do not cover every screen state, and no screen reader or manual review has been done.

The full list is in [docs/LIMITATIONS.md](docs/LIMITATIONS.md).

## How it is built

The work follows [`SPEC.md`](SPEC.md). Each part has requirements, a design and a task list in `.kiro/specs/`, and the code is written test first. [`PROGRESS.md`](PROGRESS.md) records where the work stopped. In those files, `F-` IDs are functional scenarios and `T-` IDs are technical tests, listed in the tables of sections 3 and 4 of each part's `design.md` (for example `.kiro/specs/part-4-hardening/design.md`), and `B` IDs such as B13 are batches of tasks, listed in section 2.21 of that file.

## Licence

MIT. See [`LICENSE`](LICENSE).
