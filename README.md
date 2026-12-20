# Pulse

Pulse runs HTTP checks against a server-approved target and keeps seven days of check history in MongoDB. Each account owns its services. This version supports manual checks.

## Run locally

Use Node **22.19.0**, npm 10 and **MongoDB Community Server 8.0**. The default setup runs a native single-node replica set on loopback. A standalone MongoDB process cannot commit the check and service update together.

- **Windows** — Install MongoDB Server 8.0. The launcher checks `C:\Program Files\MongoDB\Server\8.0\bin\mongod.exe`, then PATH. For a custom installation, set `$env:MONGOD_BIN = 'C:\path\to\mongod.exe'` in PowerShell. Use `npm.cmd` in place of `npm` if the shell blocks PowerShell scripts.
- **macOS or Linux** — Install the MongoDB server binary and make `mongod` available on PATH, or run `export MONGOD_BIN=/path/to/mongod`. Use a writable checkout.

From the root on either platform, run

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

Set `MONGODB_URI` and `MONGODB_TEST_URI` privately in `.env` with explicit, different database names and access to create indexes. The test name must end in `_test`. Run `npm run db:check` before starting the app. The local Windows setup is the verified path.

## Make the first check

1. Create an account with an email and an 8–128 character password.
2. Choose **Add service**, then **Use demo**. Confirm **Courses API**, expected HTTP 200 and the top-level field `courses` with type `array`. Select **Create service**.
3. Select **Run now** once. The separate fixture returns an empty array. Expect **Healthy**, HTTP 200, the measured latency, a local timestamp and a check ID. Refresh and restart the app. The ID should stay the same.
4. For a failed observation, create another service expecting HTTP 201 from that same target. The check completes and records the actual HTTP 200 alongside the mismatch.

The `demo-courses` destination comes from `server/src/config/targets.ts`. Setting `DEMO_MODE=false` disables the fixture and removes it from target choices. The browser cannot supply a URL, headers or a path. A rule can require an array, object, string, number or boolean. A status-only check skips JSON parsing. The body limit is 64 KiB and the default deadline is 3 seconds including the body.

Mutations require JSON, the configured `Origin` and `X-Pulse: 1`. Send an empty object for logout and Run now. Login and registration share a 15-request limit per minute per IP. Run now allows 30 per minute per IP. A second in-flight check on the same service returns 409. The lock is local to the single server process.

## Verify

Run these from a second terminal with the replica set available.

```sh
npm run lint
npm run typecheck
npm test
npm run build
npm run smoke
```

Vitest runs once. The integration tests and browser check require the dedicated test database. The browser check additionally requires installed Chrome, or set `PULSE_BROWSER=msedge` for Edge. It starts its own app on ports 15173, 14000 and 14010, uses disposable accounts, compares the browser response with a direct MongoDB read, restarts Node and checks a second session. Screenshots stay in ignored `test-results/`. The smoke run leaves its disposable records in the test database for inspection.

See [test evidence](docs/testing.md) for the recorded runs and [the Run now trace](docs/code0-usage.md) for the code path.
