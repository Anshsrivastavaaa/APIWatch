# Pulse

**API monitoring and incident management for developers** · [Ansh Srivastava](https://github.com/Anshsrivastavaaa) · [APIWatch repository](https://github.com/Anshsrivastavaaa/APIWatch)

A course catalog can return HTTP 200 and still break the page that lists courses. Pulse checks the status code and, optionally, the type of a top-level JSON field. In the demo, `{"courses":[]}` passes and `{"courses":null}` fails. Three consecutive failures open one automatic incident. A passing check records recovery, and the owner decides when to close the incident.

[Run locally](#run-locally) · [Reproduce an incident](#reproduce-an-incident) · [Screenshots](#demo-captures) · [Architecture](#architecture) · [Code0 usage](#development-with-code0) · [Test results](docs/testing.md#release-verification)

![Courses API is Down after three failed checks. HTTP 200 returned null instead of an array.](docs/screenshots/failed.png)

## Features

- **Monitor services.** Add a service, edit its rule, pause or resume monitoring, or run a check on demand. Scheduled checks continue while the server runs, even with the browser closed.
- **Investigate failures.** Compare response times, HTTP status and validation results in check history. Open incidents for a specific service, search by title or filter by status and severity.
- **Track recovery.** Add private notes, report a separate manual incident and confirm resolution with a reason. A failed check before confirmation returns the same automatic incident to Investigating.
- **Share selected updates.** Preview a public label and approve individual updates for a read-only status page. Private notes and technical details stay out of the visitor response.

## Run locally

Use Node.js **22.19.0** (see [`.nvmrc`](.nvmrc)) and the root lockfile. The documented Windows setup uses npm **10.9.3** and MongoDB Community Server **8.0**. Install MongoDB Server before starting. The [launcher](scripts/db.mjs) creates a single-node replica set for transactions. The demo needs no external API key.

For a new checkout, clone the repository first. If you already have a checkout, start in its root and skip these two commands.

```sh
git clone https://github.com/Anshsrivastavaaa/APIWatch.git
cd APIWatch
```

```sh
npm ci
npm run db:up
npm run db:check
npm run dev
```

Open [Pulse](http://127.0.0.1:5173/login) and choose **Create account**. Use an email and an 8–128 character password. Keep the hostname consistent with `APP_ORIGIN`. With the defaults, [the health endpoint](http://127.0.0.1:5173/api/health) should return HTTP 200 with `{"data":{"ready":true}}`.

| Local component | Default port | What to check |
|---|---:|---|
| Vite client | 5173 | Proxies `/api` to Express |
| Express API | 4000 | Starts after the transaction and index checks |
| Demo HTTP service | 4010 | Serves the selected response for each demo monitor |
| MongoDB replica set | 27018 | Runs `rs0` on loopback and stores data under `.pulse/mongodb/` |

`db:up` starts or reuses this checkout’s local primary. It creates `.env` from [`.env.example`](.env.example) with a random session secret if the file is absent. `db:check` commits a temporary insert, read and delete in both the application and test databases. Stop the app with Ctrl+C, then run `npm run db:down` to stop the local database. Data stays on disk.

<details>
<summary>Custom MongoDB installation and troubleshooting</summary>

- **Windows** — Set `$env:MONGOD_BIN = 'C:\path\to\mongod.exe'` for a custom installation. Otherwise the launcher checks `C:\Program Files\MongoDB\Server\8.0\bin\mongod.exe` and falls back to `mongod` on PATH. Use `npm.cmd` if PowerShell blocks `npm.ps1`.
- **Linux or macOS** — Put `mongod` on PATH or run `export MONGOD_BIN=/path/to/mongod`. The variable takes an executable path. Use a writable checkout and check `.pulse/mongodb/mongod.log` if startup fails.
- **Existing replica set** — Skip `db:up` and `db:down`. To create a new `.env` with a random secret without printing it, run the following once from the root. It refuses to overwrite an existing file.

```sh
node -e "const fs=require('node:fs');const key=require('node:crypto').randomBytes(48).toString('base64url');fs.writeFileSync('.env',fs.readFileSync('.env.example','utf8').replace('SESSION_SECRET=','SESSION_SECRET='+key),{flag:'wx',mode:0o600})"
```

Set `MONGODB_URI` and `MONGODB_TEST_URI` privately in `.env`. Use distinct, explicitly named databases with permissions for transactions and indexes. The test name must end in `_test`. Allow disposable sibling databases ending in `_monitoring_test` and `_browser_test` too. Keep `SESSION_SECRET` at least 32 characters long. Run `npm run db:check` before starting the app.

</details>

## Reproduce an incident

Choose **Add service → Use demo → Create service**. Keep the **Courses API** preset with expected status `200` and `courses` as an `array`. New services are due immediately. Count **all completed checks**, including scheduled ones. Changing **Demo response** affects future requests without adding a history entry.

| Action | Service | Automatic incident |
|---|---|---|
| Leave **Healthy** selected. Wait for a scheduled pass or choose **Run now**. Refresh and find the same check ID in history. | Healthy | None |
| Select **Wrong type**. Use **Run now** until two consecutive failures appear. | Degraded despite HTTP 200 | None |
| Complete the third consecutive failure. | Down | One high-severity incident opens in Investigating |
| Run a fourth failure. Open the incident, enter a private note and select **Add note**. | Down | The same incident stays open |
| Follow **Courses API**, select **Healthy** and run again. | Healthy | Monitoring, awaiting confirmation |
| Optionally [share the recovery](#share-a-local-status-page) now. Then open the incident, enter a **Reason** and choose **Confirm resolution**. | Healthy | Resolved, with a timestamp and duration |

Confirmation requires enabled monitoring and a fresh healthy check. If the result is stale, run another check. Try **Unavailable** for HTTP 503 or **Slow** to exceed the default three-second deadline.

For an unrelated issue, use **Incidents → Report incident**. A manual incident can move from Investigating to Identified to Monitoring to Resolved. From Identified or Monitoring, the owner can return it to Investigating. These transitions leave measured health unchanged.

### Share a local status page

Services start private. On the service page, choose **Publish service**, enter a public label, review the preview and select **Confirm publication**. On an **open** incident, choose **Public update**, enter visitor-facing text and select **Confirm public update**. The private **Add note** form is separate.

Open the link from **View status page** in a signed-out window. Anyone who can reach `/status/:slug` can see the published services. The default address is local to this machine. A fresh healthy service shows **Monitoring** while any incident remains open, then **Operational** after the last one closes. Paused monitoring takes priority over stale or missing results, which otherwise show **Unknown**. Down appears as **Unavailable**.

**Unpublish** removes the service from subsequent public requests. The public API returns 404 when no services remain visible. Previously approved updates appear in the preview and become visible again if you republish.

### Demo captures

| [Owner dashboard](docs/screenshots/dashboard.png) | [Signed-out status page](docs/screenshots/public.png) |
|---|---|
| ![Two of six checks passed. The latest check is healthy and one incident is in Monitoring.](docs/screenshots/dashboard.png) | ![Course catalog shows Monitoring with one approved recovery update.](docs/screenshots/public.png) |

The dashboard shows **33.3%** because two of six checks passed. Compare the [owner’s recovery view](docs/screenshots/recovery.png) with the [resolved timeline](docs/screenshots/resolved.png). The owner sees both notes. Only the approved update appears on the visitor page. I recorded [my walkthrough](docs/testing.md#developer-walkthrough) in a separate session.

## Architecture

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
  DB -->|Published services| Public[Public fields only]
  Public --> Visitor[Signed-out status page]
```

| Layer | Technology and responsibility |
|---|---|
| [Client](client/src/) | React, TypeScript, Vite, TanStack Query, Tailwind CSS and Recharts provide the forms, dashboard and history charts |
| [Server](server/src/) | Node.js and Express handle routes, sessions, ownership and scheduling. Zod validates input and Argon2id hashes passwords. |
| [Storage](server/src/models/) | Mongoose stores users, services, checks and incidents in MongoDB. A MongoDB session store keeps login state. |
| [Tests](server/tests/) | Vitest and Supertest exercise the API and database. Playwright drives the [browser checks](scripts/smoke.mjs). |

**One probe per run.** Manual and scheduled checks share a [per-service guard](server/src/monitoring/control.ts). The [runner](server/src/monitoring/runCheck.ts) makes the GET before starting a transaction. A transaction retry reuses the observation. The check, service state and any incident change commit together.

**One active automatic incident per service.** The [lifecycle rules](server/src/incidents/lifecycle.ts) reuse the active incident. A [partial unique index](server/src/models/incident.ts) enforces that constraint in MongoDB. Manual incidents can coexist with it.

**Separate visitor view.** The [public route](server/src/public/status.ts) returns the public label, derived status, last check time and approved update text and times for each published, unarchived service.

<details>
<summary>API examples</summary>

Private requests use the owner’s session. Mutations require JSON, the configured `Origin` and `X-Pulse: 1`. Send `{}` to `POST /api/services/:id/checks`. HTTP 201 means the observation was stored. Inspect `data.check.passed` and `data.check.httpStatus` for the target result. A concurrent manual check on the same service returns 409.

| API | Contract |
|---|---|
| `GET /api/dashboard` | Owner totals, combined metrics, service summaries, active and recent incidents |
| `GET /api/services?health=paused` | Filter by healthy, degraded, down, unknown, paused or stale. Supports literal search with `q`. |
| `GET /api/services/:id/public-preview` | Owner-only view of the visitor fields, including previous public updates |
| `PATCH /api/services/:id` | Send `{"published":true,"publicLabel":"Catalog","confirmed":true}` to publish or `{"published":false}` to unpublish |
| `POST /api/incidents/:id/updates` | Send `text` with optional `visibility` defaulting to `private`. Public visibility requires `confirmed: true` on an open incident for a published service. |
| `GET /api/public/status/:slug` | Anonymous, read-only and uncached. Unknown or empty pages return 404. |

</details>

## Operating limits

- **Targets.** Choose a [server-configured target](server/src/config/targets.ts). To add `trusted`, set `TRUSTED_TARGET_URL` to an HTTPS endpoint you operate without embedded credentials or a fragment, then restart. `DEMO_MODE=false` disables the local fixture. Without another configured target, you cannot add a service.
- **Checks.** Select an expected HTTP status from 200 to 299. The [probe](server/src/monitoring/probe.ts) rejects redirects and enforces a 64 KiB body limit. The optional JSON rule checks one top-level field for an array, object, string, number or boolean. The deadline includes reading the body.
- **Scheduling.** Run one server process. The [scheduler](server/src/monitoring/scheduler.ts) scans every second and allows four scheduled checks at once. Each stored check sets the next due time 60 seconds later by default. Demo mode also allows `CHECK_INTERVAL_MS=10000`. Restarting resets demo responses to Healthy. Results older than two intervals plus the timeout are stale.
- **Service changes.** Pause blocks both triggers and resets the failure streak. Resume makes a check due immediately. Renaming preserves history. Changing the target, expected status or JSON rule starts a new sample window and requires any automatic incident to be resolved first. Archiving requires all incidents to be closed.
- **Pass rate.** The [dashboard](server/src/routes/dashboard.ts) divides total passes by total samples, using the latest 100 unexpired checks per non-archived service in its current window, including paused services. A service with no samples adds nothing. Checks expire after seven days. Incident timelines persist. These samples cannot establish exact downtime between checks.

## Development with Code0

I gave Code0 my implementation plan in one request and used Codex through Code0 to build Pulse. Code0 helped me implement JSON validation, track consecutive failures and keep recovery separate from owner confirmation.

I then checked all three behaviors myself in the browser. I saw why two HTTP 200 responses failed for different reasons, confirmed that four consecutive failures left one open incident, and verified that a passing check left the final decision to me.

[How I used Code0](docs/code0-usage.md) explains each activity and its outcome. [My walkthrough](docs/testing.md#developer-walkthrough) lists the check times and incident transitions.

## Verify

Keep the replica set running. From the repository root, run the following in order. The last two commands launch their own app instances and share ports 15173, 14000 and 14010. Run them sequentially with Chrome installed. To select an installed Edge browser in PowerShell, set `$env:PULSE_BROWSER = 'msedge'` first.

```sh
npm run lint
npm run typecheck
npm test
npm run build
npm run smoke
npm run smoke:dashboard
```

If Vite reports access denied while loading its configuration on Windows, use the [alternate workspace build commands](docs/testing.md#windows-build-verification). The [verification record](docs/testing.md#release-verification) covers the 50 Vitest tests in five files, the browser and MongoDB comparison, and the dashboard checks at 390 and 1440 pixels.

[Project license](LICENSE) · [shadcn/ui attribution](client/src/components/ui/LICENSE.md)
