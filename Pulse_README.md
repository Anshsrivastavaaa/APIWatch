# Pulse

Pulse monitors APIs and keeps a timeline of incidents. It can catch a broken response even when the server returns HTTP 200.

Take the course catalog in the demo. An empty list, `{"courses":[]}`, is valid. Change that to `{"courses":null}` and a page that calls `courses.map()` will break. Both responses have the same HTTP status. Pulse lets you specify that `courses` must be an array.

![Pulse flags a null courses field even though the request returned HTTP 200](docs/screenshots/failed.png)

## Run locally

Install **Node.js 22.19.0** and **MongoDB Community Server 8.0**. The demo runs locally without an API key.

```sh
git clone https://github.com/Anshsrivastavaaa/APIWatch.git
cd APIWatch
npm ci
npm run db:up
npm run db:check
npm run dev
```

Open [Pulse](http://127.0.0.1:5173/login) and choose **Create account**. If the app doesn't load, check [API readiness](http://127.0.0.1:5173/api/health).

The [database launcher](scripts/db.mjs) creates a local MongoDB replica set on port 27018 and generates `.env` on first use. If it can't find MongoDB, set `MONGOD_BIN` to the full path of the `mongod` executable. On Windows, use `npm.cmd` if PowerShell blocks `npm`.

To stop Pulse, press Ctrl+C and run `npm run db:down`. Your data stays in `.pulse/mongodb/`.

## Reproduce an incident

1. Choose **Add service → Use demo → Create service**. Keep the Courses API preset. Wait for the first passing check.
2. Change **Demo response** to **Wrong type**. Click **Run now** until you see three consecutive failures. Scheduled checks count too.
3. The first two failures leave the service Degraded. The third marks it Down and opens an investigation. Run one more failing check and you’ll still see one incident.
4. Return to Courses API, select **Healthy** and run one more check. The service turns Healthy, but the incident stays open in Monitoring.
5. Open the incident, enter a reason and select **Confirm resolution**.

The distinction in step four matters if an API fails intermittently. A single good response tells you the latest request worked. If the next one fails before you confirm recovery, Pulse moves the same incident back to Investigating.

### Demo captures

[Owner dashboard](docs/screenshots/dashboard.png) · [Recovery](docs/screenshots/recovery.png) · [Resolved timeline](docs/screenshots/resolved.png) · [Public status page](docs/screenshots/public.png)

You can also report incidents manually, filter them by severity or status, and add private notes. Services start private. **Publish service** lets you preview what visitors will see, and **Public update** lets you share a specific message. The default status page runs on your machine.

## Architecture

The React client uses TypeScript, Vite, TanStack Query, Tailwind CSS and Recharts. A Node.js and Express server handles sessions, checks and incident updates. Mongoose stores the results in MongoDB.

**Run now** and the scheduler call the [same runner](server/src/monitoring/runCheck.ts). It makes the HTTP request once, then saves the check, service health and incident changes in one transaction. If MongoDB retries the transaction, Pulse can reuse the response without calling the monitored API again.

The [incident rules](server/src/incidents/lifecycle.ts) decide when to open an investigation. A [MongoDB index](server/src/models/incident.ts) limits each service to one open automatic incident. Manual incidents can exist alongside it.

## Development with Code0

I gave Code0 my implementation plan in one request and used Codex through the extension to build Pulse. Code0 helped implement the JSON validator, the consecutive failure counter and the owner confirmation step. Here’s how I checked each one in the browser.

- **JSON validation.** I left the demo on Healthy and asked Pulse to look for an array called `LLM`. The check failed because the demo returns `courses`. That was a useful reminder that a failed check can also mean I configured the monitor incorrectly.
- **Incident creation.** I compared the check history with the incident timeline. The third failure opened the incident at 20:29:42. The fourth came one second later and left just one incident open.
- **Recovery.** A passing check moved the incident to Monitoring. I confirmed resolution 43 seconds later and checked that the timeline credited the system for recovery and me for closing it.

[How Code0 helped with each task](docs/code0-usage.md) · [My test results](docs/testing.md#developer-walkthrough)

## Verify

Keep MongoDB running. Run the commands in order from the repository root. The last two use Chrome and share ports, so let the first finish before starting the second.

```sh
npm run lint
npm run typecheck
npm test
npm run build
npm run smoke
npm run smoke:dashboard
```

Both browser suites passed when I ran them locally. The [test record](docs/testing.md#release-verification) includes the automated checks and the [Windows build workaround](docs/testing.md#windows-build-verification).

## Operating limits

Pulse runs with one server process and checks [preconfigured targets](server/src/config/targets.ts). The JSON rule checks one top-level field. Checks expire after seven days. Incident timelines persist. The dashboard pass rate measures successful checks, so an outage between checks can go undetected.

[License](LICENSE) · [shadcn/ui attribution](client/src/components/ui/LICENSE.md)

