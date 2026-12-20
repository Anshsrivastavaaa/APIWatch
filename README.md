# Pulse

A course catalog can return HTTP 200 and still break its clients. Pulse checks the status code and, optionally, the type of a top-level JSON field. With the demo rule, `{"courses":[]}` passes and `{"courses":null}` fails.

Register locally, run a check, investigate an incident and confirm recovery. Each owner gets a private dashboard with check history, response times and incident timelines. Owners can share selected services on a read-only status page.

[Run locally](#run-locally) · [Reproduce an incident](#reproduce-an-incident) · [Screenshots](#demo-captures) · [Test evidence](docs/testing.md#release-verification)

![Dashboard with one healthy service and a recovered incident awaiting confirmation](docs/screenshots/dashboard.png)

## How a check works

```mermaid
flowchart LR
  UI[React and TanStack Query] -->|Run now| API[Express session and owner check]
  API --> Runner[Per-service guard and runner]
  Timer[Node scheduler] -->|Due services| Runner
  Runner -->|GET| Target[Loopback fixture or configured HTTPS target]
  Target -->|Status and bounded body| Rule[Validate response]
  Rule -->|One transaction| DB[(MongoDB replica set)]
  DB -->|Owner-scoped results| API
  API --> UI
  DB -->|Published services| Public[Public field selection]
  Public --> Visitor[Signed-out status page]
```

The React and TypeScript client uses Vite, Tailwind and Recharts. Express stores sessions in MongoDB and derives the owner from the session. Private service queries include that owner. An incident must belong to one of the owner's services. The [public route](server/src/public/status.ts) builds a separate response with only visitor-facing fields.

The [runner](server/src/monitoring/runCheck.ts) makes one HTTP request before starting the Mongoose transaction. A retry can repeat the database writes without sending a second probe. If a write fails, MongoDB rolls back the check, service changes and incident event together. A database fault therefore cannot count as a failed observation.

## Run locally

Tested on Windows with **Node 22.19.0**, **npm 10.9.3**, **MongoDB Community Server 8.0.13** and **Chrome 159.0.8154.110**. Use the Node version in `.nvmrc` and the root lockfile. The local launcher creates a single-node replica set for transactions. MongoDB Server must be installed. Chrome is needed for the browser tests.

- **Windows** — Install MongoDB Server 8.0. The launcher checks `C:\Program Files\MongoDB\Server\8.0\bin\mongod.exe`, then PATH. For a custom installation, set `$env:MONGOD_BIN = 'C:\path\to\mongod.exe'` in PowerShell. Use `npm.cmd` in place of `npm` if the shell blocks PowerShell scripts.
- **macOS or Linux** — Install the MongoDB server binary and make `mongod` available on PATH, or run `export MONGOD_BIN=/path/to/mongod`. Use a writable checkout.

In a fresh checkout, leave ports 27018, 4000, 4010 and 5173 free. Run these commands at the repository root. No account, API key or existing database is needed.

```sh
npm ci
npm run db:up
npm run db:check
npm run dev
```

Open [Pulse](http://127.0.0.1:5173/login) using the exact origin in `.env`. [Readiness](http://127.0.0.1:5173/api/health) should return HTTP 200 and `data.ready` set to true.

- `db:up` starts or reuses this checkout's `rs0` on `127.0.0.1:27018`, initializes it once and waits for a writable primary. Data and the server log stay under `.pulse/mongodb/`. It creates `.env` from `.env.example` with a random 48-byte session secret on first use and preserves an existing file.
- `db:check` commits a temporary insert, read and delete in each database. Defaults are `pulse` and `pulse_test`. The app also checks transaction support and awaits indexes before listening.
- One Node process runs Vite on 5173, Express on 4000 and the HTTP fixture on 4010. Vite proxies `/api`. All three bind to loopback. Keep ports distinct and use the same hostname throughout. The local setup uses HTTP. A secure cookie requires HTTPS when using an HTTPS origin.
- Stop the app with Ctrl+C. Restart with `npm run dev`. To stop the local database separately, use `npm run db:down`. The script checks the replica set, binding and data path before shutdown. Data stays on disk.

For an existing Atlas replica set, skip `db:up` and `db:down`. To create a fresh local configuration without printing a secret, run this once in PowerShell or a POSIX shell. It refuses to overwrite an existing file.

```sh
node -e "const fs=require('node:fs');const key=require('node:crypto').randomBytes(48).toString('base64url');fs.writeFileSync('.env',fs.readFileSync('.env.example','utf8').replace('SESSION_SECRET=','SESSION_SECRET='+key),{flag:'wx',mode:0o600})"
```

Set `MONGODB_URI` and `MONGODB_TEST_URI` privately in `.env` with explicit, different database names and access to create indexes. The test name must end in `_test`. The monitoring and browser suites use isolated sibling databases ending in `_monitoring_test` and `_browser_test`. Allow test access to those names too. Run `npm run db:check` before starting the app. The local Windows setup is the verified path.

## Make the first check

1. Create an account with an email and an 8–128 character password.
2. Choose **Add service**, then **Use demo**. Confirm **Courses API**, expected HTTP 200 and the top-level field `courses` with type `array`. Select **Create service**.
3. Select **Run now** once. The separate fixture returns an empty array. Expect **Healthy**, HTTP 200, the measured latency, a local timestamp and a check ID. Refresh and restart the app. The manual result should remain in history alongside any scheduled checks.
4. For a failed observation, create another service expecting HTTP 201 from that same target. The check completes and records the actual HTTP 200 alongside the mismatch.

The `demo-courses` destination comes from `server/src/config/targets.ts`. Setting `DEMO_MODE=false` disables the fixture and removes it from target choices. The browser cannot supply a URL, headers or a path. A rule can require an array, object, string, number or boolean. A status-only check skips JSON parsing. The body limit is 64 KiB and the default deadline is 3 seconds including the body.

To add a second target, set `TRUSTED_TARGET_URL` in the server's local environment to a trusted HTTPS endpoint you operate, then restart. Use an absolute address without credentials or a fragment. The browser can select the ID `trusted` and sees the label **Configured HTTPS endpoint**. Pulse sends a GET without user credentials and refuses redirects.

## Monitor a service

The server scans once a second for due checks and runs up to four scheduled probes at once. New and resumed services are due immediately. Each completion, including a manual run, schedules the next check 60 seconds later. To shorten the interval locally, set `CHECK_INTERVAL_MS=10000` with `DEMO_MODE=true` and restart. Closing the browser leaves the scheduler running. Restarting the server checks overdue services once.

**Pause** blocks both triggers and clears the streak. **Resume** shows Unknown until the next result arrives. A check older than two intervals plus the timeout is stale. Renaming preserves history. Changing the target, expected status or JSON rule starts a new sample window and requires any automatic incident to be resolved first. Pass rate uses the newest 100 unexpired observations in the current window, independent of page size. **Archive service** requires confirmation and no open incidents. It disables and hides the service while preserving its records.

### Reproduce an incident

In **Courses API**, select a **Demo response**. Each selection controls future HTTP requests to that service. A mode change alone adds no check. A restart restores Healthy mode.

| Selection | Mode | Fixture response | Result for the default rule |
|---|---|---|---|
| Healthy | `healthy` | HTTP 200 with an empty courses array | Pass |
| Wrong type | `wrong_type` | HTTP 200 with a null courses field | WRONG_TYPE |
| Unavailable | `unavailable` | HTTP 503 | HTTP_STATUS |
| Slow | `slow` | Delayed beyond the deadline | TIMEOUT |

Keep the default 60-second interval. Count all completed checks on screen, including scheduled ones.

1. Start with one healthy result. Select **Wrong type** and use **Run now** until three consecutive failures appear. Each returns HTTP 200. The first two show Degraded. The third shows Down and opens a high-severity automatic incident.
2. Run a fourth failure. Open the same incident, enter a private investigation note and select **Add note**. The runner reuses the active automatic incident. A partial unique index also prevents a second active automatic incident for this service.
3. Follow **Courses API**, switch to **Healthy** and run again. The service returns to Healthy while the incident moves to Monitoring. A failure before confirmation returns that same incident to Investigating.
4. After a fresh pass, open the incident, enter a reason and choose **Confirm resolution**. Look for the closing time on the timeline. Monitoring must be enabled. A later outage gets a new incident.

To record a separate issue, open **Incidents** and select **Report incident**. Manual incidents progress from Investigating to Identified to Monitoring to Resolved. From Identified or Monitoring you can return to Investigating with a reason. Incident changes leave measured health alone. Descriptions, transition reasons and private notes stay private.

Mutations require JSON, the configured `Origin` and `X-Pulse: 1`. Send an empty object for logout and Run now. Login and registration share a 15-request limit per minute per IP. Run now allows 30 per minute per IP. A second in-flight check on the same service returns 409. The lock is local to the single server process.

## Use the dashboard

Sign in to open [Dashboard](http://127.0.0.1:5173/dashboard). The dashboard prioritizes services that need attention and refreshes every ten seconds while visible. Its totals include paused services and exclude archived services. The pass rate adds successful checks across all services and divides by their combined sample count. Each service contributes at most 100 unexpired checks since its last monitoring configuration change. A service with no observations contributes zero samples.

Use **Services** to search by name, filter by health, pause or run a check. Service details show the latest HTTP result alongside the JSON validation outcome. The response chart breaks wherever a request timed out or returned no HTTP response. History shows the measured elapsed time for those attempts. The incident timer starts when Pulse detects or records the incident. The actual outage may have started earlier.

## Share a local status page

All services start private. To share one, open its details, select **Publish service**, supply a public label and review the preview. **Confirm publication** exposes only that label, derived status, last check time and approved update text and times. Use **View status page** to open the read-only page at `/status/:slug`. Anyone who can reach the app and has the link can read it. The default loopback URL is a local demo.

**Add note** always writes privately. On an open incident for a published service, **Public update** starts with a separate empty draft. Review its text and select **Confirm public update**. Treat public labels and updates as visitor-facing text. Leave account details, private URLs and credentials out.

The visitor sees Paused for disabled monitoring, Unknown for absent or stale observations, Unavailable for Down, and Degraded for degraded health. A fresh healthy observation appears as Monitoring while any incident remains open. It becomes Operational when all incidents are resolved.

**Unpublish** removes the service from subsequent anonymous requests. Archiving also removes it. When nothing is published, the link returns 404 from the public API. Earlier approved updates remain in the owner's records and appear in the preview before republishing. The public view refreshes every ten seconds while visible.

| API | Contract |
|---|---|
| `GET /api/dashboard` | Owner totals, combined metrics, service summaries, active and recent incidents |
| `GET /api/services?health=paused` | Filter by healthy, degraded, down, unknown, paused or stale. Supports literal search with `q`. |
| `GET /api/services/:id/public-preview` | Owner-only view of the visitor fields, including previous public updates |
| `PATCH /api/services/:id` | Send `{"published":true,"publicLabel":"Catalog","confirmed":true}` to publish or `{"published":false}` to unpublish |
| `POST /api/incidents/:id/updates` | Send `text` with optional `visibility` defaulting to `private`. Public visibility requires `confirmed: true` on a published service. |
| `GET /api/public/status/:slug` | Anonymous, read-only and uncached. Unknown or empty pages return 404. |

## Demo captures

These screenshots follow one disposable Courses API service on the local 60-second schedule. One scheduled pass, four manual failures and a manual recovery give the dashboard its 2/6 pass rate.

| [Failed HTTP 200](docs/screenshots/failed.png) | [Incident timeline after confirmation](docs/screenshots/resolved.png) |
|---|---|
| ![HTTP 200 with a null courses field opens one incident on failure three](docs/screenshots/failed.png) | ![One opening, a private demo note, recovery, an approved public update and one owner confirmation](docs/screenshots/resolved.png) |

Compare the [owner’s recovery view](docs/screenshots/recovery.png) with the [signed-out status page](docs/screenshots/public.png). Only the approved update appears for visitors. The private note in the owner screenshot contains synthetic demo text.

## Operating limits

- Run a single scheduler process. The in-memory guard and four-probe limit apply to that process. Multiple workers would need a shared lease or atomic job claim, expiry for crashed workers and idempotent writes. The incident index alone cannot prevent duplicate HTTP requests.
- Only server-configured targets can be checked. The demo runs on loopback. A remote viewer needs a separately hosted instance with its own origin, secrets and HTTPS setup.
- The pass rate describes recent observations. It cannot measure the exact duration of an outage between checks. Checks expire after seven days. Incident timelines remain available after check expiry.
- The Windows loopback setup is the verified path. Atlas, macOS, Linux, Edge and remote deployment have no recorded walkthrough here.

## Verify

Run these from a second terminal with the replica set available.

```sh
npm run lint
npm run typecheck
npm test
npm run build
npm run smoke
npm run smoke:dashboard
```

Vitest runs once. The integration tests use isolated MongoDB databases, a controlled clock and a real loopback HTTP server. The browser check additionally requires installed Chrome, or set `PULSE_BROWSER=msedge` for Edge. It starts its own app on ports 15173, 14000 and 14010. The first phase disables the timer for deterministic manual checks, restarts Node, compares results against MongoDB, checks a second session and exercises the incident forms. The second phase closes Chrome and starts the scheduler at the 10-second demo interval. The browser reopens to verify the saved timestamp and ID. Screenshots stay in ignored `test-results/`. The smoke run leaves its disposable records in the browser test database for inspection.

Run the two smoke commands sequentially because they share ports. `npm run smoke:dashboard` uses disposable browser test accounts at 1440 and 390 pixels. It tests the private workflow, validation, chart gaps, anonymous field selection, publication previews, immediate 404 after unpublishing and account switching. It never publishes production data.

On 20 December 2026, the clean Windows run passed lint, both type checks, **50 tests in five files**, both production builds and both browser suites. See [the acceptance matrix](docs/testing.md#release-verification) for results, setup fixes and remaining gaps.

## Development evidence

A saved Code0 plan proposed comparing the browser result with MongoDB across reload and restart. The [browser test](scripts/smoke.mjs) now checks this directly. The original exchange and independent developer observations are missing, so the [activity log](docs/code0-usage.md) lists no completed Code0 activities. OpenAI Codex assisted with implementation and verification, including the cold-start fix, dependency updates, Chrome walkthrough and documentation.

UI controls adapted from shadcn/ui retain the [upstream license](client/src/components/ui/LICENSE.md).
