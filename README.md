# request-tracker

An internal request tracker with change history and undo, built with Next.js, TypeScript, Node and Python using spec-driven development and TDD. Parts 1 to 5 are built: the MVP, live updates, automation, UI polish, hardening, and drafts with conflict resolution (Part 5, optional). The reviews, coverage and audits for Parts 4 and 5 are done. All user checks are ticked. The requirements, design and tasks of Part 5 live in `.kiro/specs/part-5-branch-merge/`.

**Demo:** https://jewkoh.github.io/request-tracker/

The demo runs entirely in your browser. There is no server behind it, and your requests are saved in your browser's `localStorage` only. Clearing site data removes them. Tabs of the demo in the same browser show each other's changes without a refresh. The demo also simulates `workflow` in the browser, and it has no status bar because no service runs.

## Highlights

- Create a request with a title and a priority, edit it, and see who changed what and when. [More](docs/FEATURES.md)
- Undo the last change to a request, and keep stepping back through earlier changes. [More](docs/FEATURES.md)
- A change made in one window appears in another without a refresh. [More](docs/FEATURES.md)
- A new high priority request is assigned to `on-call` with no user action. [More](docs/FEATURES.md)
- A status bar shows `history`, `realtime` and `workflow` as `up`, `down` or `checking`. [More](docs/FEATURES.md)
- Start a draft from any event in a request's history, and merge it back. Optional, and not in demo mode. [More](docs/FEATURES.md)
- Demo mode runs in the browser with no services. [More](docs/FEATURES.md)

## Built with

- `services/history`: Node, Express and TypeScript. Stores every change as an event in an append-only file, and works out current state from those events. Owns undo. Port 3001.
- `services/realtime`: Node, TypeScript and `ws`. Receives each saved event from `history` and pushes it to open browsers over a WebSocket. Stores nothing. Port 3002.
- `services/workflow`: Python, FastAPI and Uvicorn. Receives each new request's event, and asks `history` to assign a high priority request to `on-call`. Stores its runs in SQLite. Port 8000.
- `web`: Next.js (App Router, static export), React and TypeScript. Port 3000.

## Quick start

You need Node.js 24 and Python 3.11 or later.

```bash
cd services/workflow
python3 -m venv .venv
.venv/bin/pip install -r requirements-dev.txt
cd ../..
npm install
cp services/history/.env.example services/history/.env   # and the same for realtime, workflow and web
npm run dev
```

Set the three tokens in the `.env` files, then open http://localhost:3000. The full steps are in [docs/RUN-LOCALLY.md](docs/RUN-LOCALLY.md).

## Known limitations

- **There is no user login.** Anyone who can reach `history` can act as Alice or Bob.
- **There is no TLS or mTLS.** Everything is meant to run on one machine.
- **Demo mode gives no security guarantees.** It runs in the browser, and its data can be read and changed by anyone using that browser.
- Live updates are best effort. `realtime` stores nothing and does not replay events. A window that missed an event fetches the current state from `history`, which is the source of truth.
- **Accessibility has not been audited, and this project does not claim WCAG compliance.** It was built with keyboard use, labelled inputs and text as well as colour in mind, and the automated axe and layout checks above run on four screens. Those checks do not cover every screen state, and no screen reader or manual review has been done.

The full list is in [docs/LIMITATIONS.md](docs/LIMITATIONS.md).

## More

- [Architecture and zero trust model](docs/ARCHITECTURE.md)
- [Features](docs/FEATURES.md)
- [Run it locally](docs/RUN-LOCALLY.md)
- [Operations](docs/OPERATIONS.md)
- [Tests](docs/TESTING.md)
- [Limitations](docs/LIMITATIONS.md)
- [`SPEC.md`](SPEC.md) and [`PROGRESS.md`](PROGRESS.md)

## How it is built

The work follows [`SPEC.md`](SPEC.md). Each part has requirements, a design and a task list in `.kiro/specs/`, and the code is written test first. [`PROGRESS.md`](PROGRESS.md) records where the work stopped. In those files, `F-` IDs are functional scenarios and `T-` IDs are technical tests, listed in the tables of sections 3 and 4 of each part's `design.md` (for example `.kiro/specs/part-4-hardening/design.md`), and `B` IDs such as B13 are batches of tasks, listed in section 2.21 of that file.

## Licence

MIT. See [`LICENSE`](LICENSE).
