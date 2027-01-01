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

`WEB_ORIGIN` must be an `http` or `https` origin (scheme, host and optional port, no path), such as `http://localhost:3000`. All three services refuse to start with anything else.

There are three tokens, one for each link between services. Each token must have the same value in the two `.env` files that share it:

| Token | Files |
|---|---|
| `HISTORY_TO_REALTIME_TOKEN` | `services/history/.env` and `services/realtime/.env` |
| `HISTORY_TO_WORKFLOW_TOKEN` | `services/history/.env` and `services/workflow/.env` |
| `WORKFLOW_TO_HISTORY_TOKEN` | `services/history/.env` and `services/workflow/.env` |

The example files hold a placeholder, and a service will not start with it. Each token should be ASCII, at least 32 characters long (every service counts code points, so an emoji counts as one), and different from the other two. The services check the length and that the three differ, but not that the characters are ASCII. Make a new value for each one, for example with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. Never commit a `.env` file.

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

Data directories, what happens when `realtime` or `workflow` is not running, the outbox, the default data files and how the demo is published are described in [docs/OPERATIONS.md](OPERATIONS.md).


### Demo mode locally

`NEXT_PUBLIC_DEMO=true` makes `web` use its browser-only `DemoClient` and a simulated `workflow`, and show a banner. The services are not needed. The demo is built with `basePath` set to `/request-tracker`, so it is served under that path.

```bash
NEXT_PUBLIC_DEMO=true npm run dev -w web   # http://localhost:3000/request-tracker
```
