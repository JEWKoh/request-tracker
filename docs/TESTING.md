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
  - `services/workflow/.venv`, set up as in [RUN-LOCALLY.md](RUN-LOCALLY.md).
  - Ports 3000, 3001, 3002 and 8000 free, so stop `npm run dev` first. The tests start the services and a static file server on them.
  - `web` rebuilt with `npm run build:e2e -w tests` after every change to its code, because the tests serve the build in `web/out` and do not rebuild it.
  - Root rights on Linux for `npx playwright install --with-deps`, which installs system packages. Without root, run it without `--with-deps` and install those packages yourself.
- **Automated accessibility checks** run axe (`@axe-core/playwright`) with the WCAG 2.0 to 2.2 A and AA rule tags on four screens: the request list, the create form with an error, a selected request, and the edit form with an error. They fail on any violation. Axe finds only some faults, so passing is not proof of WCAG compliance.
- **Layout check.** At 320, 768 and 1280 px wide the same four screens are checked for horizontal scrolling. The job saves one full-page screenshot per width and uploads them as the `layout-screenshots` artifact, which GitHub keeps for 3 days. The check measures overflow only. Whether the layout looks right is for a person to judge from the screenshots.
