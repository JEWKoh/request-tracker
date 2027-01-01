# Operations

To use another data directory, pass `--data-dir` with an absolute path to a directory that exists, for example `npm run dev -w history -- --data-dir /tmp/tracker-data` or, from `services/workflow`, `PYTHONPATH=src .venv/bin/python -m workflow --data-dir /tmp/tracker-data`. `history` then uses `events.jsonl`, `delivered.jsonl` and `drafts.jsonl` in it, and `workflow` uses `runs.sqlite3`. A relative path, a missing directory or an unknown argument stops the start with exit code 1.

Saving still works when `realtime` is not running. `history` saves first, then tries to send the event to `realtime` without waiting, and writes a warning to its log if that fails.

Saving also works when `workflow` is not running. `history` keeps each new request in an outbox and sends it to `workflow` after responding, retrying every 5 seconds until `workflow` accepts it. When `workflow` starts again, `history` sends the waiting requests in order, and a high priority request created while it was stopped is assigned to `on-call` within about 5 seconds, unless `workflow` rejects an earlier waiting event (see Known limitations). Waiting requests are also sent after `history` restarts.

Every failed delivery is logged as `Delivering event seq N to workflow failed: <reason>.`, with the event's seq and a reason such as `status 503` or `TypeError`, and never with the token or the request body. If `workflow` answers an event with a 4xx status 5 times in a row, `history` parks it and logs `Parked event seq N after 5 rejections by workflow: <reason>. It is retried after history restarts.` The event stays in the event log, later events are delivered, and the parked one is not tried again until `history` restarts. To retry it, fix the cause in `workflow` and restart `history`. A network error or a 5xx answer is never parked: `history` keeps retrying it and sends no later event until it gets through.

`realtime` pings every connected browser every 30 seconds and closes a connection that did not answer before the next ping. A browser window that was closed or lost its network therefore leaves no connection behind.

The browser gives up on a call to `history` after 10 seconds and shows the usual network error. The status bar's health requests keep their own 2 second limit.

The first time `history` starts with this outbox, it sends every request already in its event log to `workflow`. Older requests that are still high priority and unassigned are then assigned to `on-call`.

By default `history` saves its data in `services/history/data/`, and `workflow` in `services/workflow/data/runs.sqlite3`. Git ignores both. `events.jsonl` holds the requests and their changes, `delivered.jsonl` records which requests `workflow` has accepted, and `drafts.jsonl` holds the drafts and records of their merges. `history` checks each line of `drafts.jsonl` when it starts, as it does for `events.jsonl`, and it stops if a draft refers to a request or an event that is not in the event log. To start again with no requests, stop the services and delete these files, and also delete `workflow`'s `runs.sqlite3`. Delete `drafts.jsonl` together with `events.jsonl`, because `history` will not start with a draft whose request is gone. If you delete only the `history` files, `workflow` keeps its runs for requests that no longer exist.

## The demo

The demo runs entirely in your browser. There is no server behind it, and your requests are saved in your browser's `localStorage` only. Clearing site data removes them. Tabs of the demo in the same browser show each other's changes without a refresh. The demo also simulates `workflow` in the browser, and it has no status bar because no service runs.

## How the demo is published

Every build of `web` is a static export. A GitHub Actions workflow (`.github/workflows/pages.yml`) builds it with `NEXT_PUBLIC_DEMO=true` and deploys it to GitHub Pages when a commit lands on `main`. In the repository settings, the Pages source must be set to "GitHub Actions".
