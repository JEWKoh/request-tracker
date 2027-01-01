# request-tracker

An internal request tracker with change history and undo, built from four small services that talk to each other.

Live site: https://jewkoh.github.io/request-tracker/ (browser-only demo of the app)

**Status:** All four processes and the demo site are built. CI jobs `test` and `e2e` passed on pull request #52, merged to `main` ([run 53072937630](https://github.com/JEWKoh/request-tracker/actions/runs/53072937630)); CI runs only on pull requests.

## Contents

[About](#about) · [Features](#features) · [Tech stack](#tech-stack) · [Architecture](#architecture) · [Project structure](#project-structure) · [Getting started](#getting-started) · [Tests and proof](#tests-and-proof) · [Security](#security) · [Known limitations](#known-limitations) · [What's next](#whats-next) · [License](#license) · [Author](#author)

## About

Users create requests with a title and a priority, edit them, and see who changed what and when. Every change is stored as an event, and the current state is worked out from those events, which is also what makes undo possible. Other windows get changes live, and a new high priority request is assigned to `on-call` automatically. The site above runs the same interface in the browser with no server. Publishing: [docs/OPERATIONS.md](docs/OPERATIONS.md). Working method: [docs/PROCESS.md](docs/PROCESS.md).

## Features

- Create a request with a title and a priority, and edit its title, priority, status and assignee.
- See each request's history, and undo the last change, repeatedly.
- A change in one window appears in another without a refresh.
- A new high priority request is assigned to `on-call` automatically.
- A status bar shows `history`, `realtime` and `workflow` as `up`, `down` or `checking`.
- Start a draft from a request's history and merge it back, resolving conflicts (not in demo mode). Demo mode needs no services. [All features](docs/FEATURES.md).

## Tech stack

- Web: Next.js ^16.5.3 (App Router, static export), React ^19.3.1, TypeScript ^7.1.2, TanStack Query ^5.108.8, Zustand ^5.1.0, zod ^4.6.7.
- Servers and data: `history` on Node.js 24 with Express ^5.3.0 and JSONL files; `realtime` with `ws` ^8.23.3; `workflow` on Python 3.11 with FastAPI 0.168.3, Uvicorn 0.58.0, httpx 0.29.0 and SQLite.
- Tests and CI: Vitest ^5.1.2, React Testing Library ^16.3.3, pytest 9.2.0, Playwright ^1.66.1, axe (`@axe-core/playwright` ^4.14.1), GitHub Actions (`ci.yml` tests, `pages.yml` demo site).

## Architecture

```
        web (Next.js :3000)
      REST /   | WebSocket \ REST
          v    |            v
 history :3001 -> realtime   workflow :8000
    ^  \   :3002 (publish)     ^  |
    |   +----- POST /events ---+  |
    +------ PATCH /requests/:id --+
```

- Four processes, each with its own port, dependencies and data. Only `history` changes request state and owns undo.
- `realtime` stores nothing and pushes saved events to browsers. `workflow` assigns high priority requests by calling `history`.
- If `realtime` or `workflow` is down, saving still works. More: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Project structure

```
docs/                architecture, features, limitations, operations, tests
services/history/    Express API, event log, undo, drafts (src, tests)
services/realtime/   WebSocket relay (src, tests)
services/workflow/   FastAPI automation service (src, tests)
web/src/app/         Next.js routes
web/src/features/    requests, history, realtime, workflow, health
tests/integration/   tests against the real services
tests/e2e/           Playwright browser tests
.github/workflows/   ci.yml (tests), pages.yml (demo site)
SPEC.md, PROGRESS.md the specification and where the work stopped
```

## Getting started

You need Node.js 24 and Python 3.11 or later.

```bash
python3 -m venv services/workflow/.venv
services/workflow/.venv/bin/pip install -r services/workflow/requirements-dev.txt
npm install
for p in services/history services/realtime services/workflow web; do cp $p/.env.example $p/.env; done
npm run dev
```

Set the three tokens in the `.env` files, then open http://localhost:3000. Demo mode (`NEXT_PUBLIC_DEMO`, default `false`): `NEXT_PUBLIC_DEMO=true npm run dev -w web`. [Full steps](docs/RUN-LOCALLY.md).

### Configuration

| Name | What it is for | Default |
|---|---|---|
| `WEB_ORIGIN` | Origin the services accept requests from (`http` or `https`, no path) | `http://localhost:3000` in the example files |
| `HISTORY_TO_REALTIME_TOKEN`, `HISTORY_TO_WORKFLOW_TOKEN`, `WORKFLOW_TO_HISTORY_TOKEN` | One token per link between services | required |
| `*_URL`, `NEXT_PUBLIC_*_URL` | Where each service and `web` find the others | in the example files |

## Tests and proof

| Kind | Command | Proves |
|---|---|---|
| Type check, unit, component | `npm run typecheck --workspaces --if-present`, `npm test --workspaces --if-present` | Types compile. `history`, `realtime` and `web` unit and component tests pass |
| `workflow` | `.venv/bin/pytest` in `services/workflow` | The Python service's own tests pass |
| Integration | `npm run test:integration -w tests` | The real services reject wrong tokens and assign `on-call` |
| End to end | `npm run build:e2e -w tests`, then `npm run test:e2e -w tests` | Browser flows, accessibility and layout checks on four screens |

CI jobs `test` and `e2e` passed on pull request #52 ([run 53072937630](https://github.com/JEWKoh/request-tracker/actions/runs/53072937630)). End-to-end tests have only been run in GitHub Actions. Full list: [docs/TESTING.md](docs/TESTING.md).

## Security

- No caller is trusted by where it is. One token per direction between services, compared in constant time, and a wrong token gets 401. The `workflow` token can only assign a high priority, unassigned request to `on-call`.
- Every request body is validated and strict. Bodies over 10 KB are refused, and writes are limited to 60 per minute per IP. A write with an `Authorization` header that is not the `workflow` token gets 401. `/ws` checks `Origin`, is receive only, and `realtime` closes connections that stop answering a ping.
- A service refuses to start with a missing or invalid setting, such as a `WEB_ORIGIN` that is not an origin. Tokens are never in Git, logs or `NEXT_PUBLIC_` variables. [Details](docs/ARCHITECTURE.md#zero-trust-model).

## Known limitations

- There is no user login: anyone who can reach `history` can act as Alice or Bob. There is no TLS or mTLS, so do not expose it to a network you do not control.
- Demo mode gives no security guarantees. Its data lives in one browser's `localStorage`. The demo site is the only hosted part.
- Live updates are best effort. `realtime` does not replay events, so a window that missed one fetches the current state.
- Accessibility has not been audited, no WCAG compliance is claimed, and no screen reader review has been done.
- The draft and merge screens have component tests only, no browser test. After a reload the page cannot offer to merge a draft. [All limitations](docs/LIMITATIONS.md).

## What's next

[`PROGRESS.md`](PROGRESS.md) lists what is still open: a browser check of the status bar, a listing endpoint for drafts, and the `httpx` deprecation warning in the `workflow` tests.

## License

MIT. See [LICENSE](LICENSE).

## Author

Built by [JEWKoh](https://github.com/JEWKoh).
