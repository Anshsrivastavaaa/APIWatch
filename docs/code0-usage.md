# Development assistance and verification

**Code0 activities verified against an original exchange and a personal test record: 0.** The available material contains one saved foundation plan. The original prompt and reply pairs and the developer’s independent observations are unavailable. The three to five required activities remain unverified.

## Evidence from the saved plan

The plan proposed a loopback MongoDB replica set, a browser check against a dedicated test database, and matching the response ID and time across refresh and restart. The implementation uses [the database launcher](../scripts/db.mjs), [the shared runner](../server/src/monitoring/runCheck.ts) and [the Chrome test](../scripts/smoke.mjs). In the clean run, the browser and MongoDB agreed on the first result, then all nine manual checks. These observations come from automation. They cannot establish the developer’s prediction or private conversation history.

## Other assistance

OpenAI Codex helped implement and test Pulse. During release verification it reproduced a cold start that left the driver connection closed, added an explicit reconnect, aligned the database packages and extended the browser checks. See commits `56090b4` and `68c31a5` and the [release verification](testing.md#release-verification). Vitest, Supertest, Playwright and a real MongoDB replica set supplied the automated evidence.

## Implementation trace

1. In `client/src/pages/Detail.tsx`, **Run now** calls the `run` mutation. `request` in `client/src/api/index.ts` sends JSON and the custom header. Vite forwards the same-origin request to Express.
2. `createApp` in `server/src/app.ts` applies origin and Mongo-backed session middleware. `authenticated` obtains the owner from the session.
3. In `server/src/routes/services.ts`, the checks POST validates the body and ID, applies the rate limit and calls `runCheck` with a manual trigger and the session owner.
4. `createRunner` in `server/src/monitoring/runCheck.ts` supplies `runCheck`. It takes the shared guard before loading the owned service, checks eligibility, resolves the configured target and generates one run ID. The scheduler uses the same runner and guard.
5. `probe` in `server/src/monitoring/probe.ts` makes the HTTP request outside the transaction. `validateResponse` checks the JSON field. The loopback listener lives in `server/src/demo/fixture.ts`.
6. The transaction reads the service and active automatic incident, inserts the check, saves the service and calls `observeIncident` in `server/src/incidents/lifecycle.ts`. The API returns 201 only after commit. The UI updates the cached service and refreshes services, incidents and check history. The history GET reads the newest 100 unexpired checks for the current configuration.

## Publication code path

1. `Sharing` in `client/src/components/Sharing.tsx` requests an authenticated preview and sends a public label plus explicit confirmation. The service PATCH validates that request under the owner's service guard.
2. `PublicUpdate` uses a separate empty draft. The incident update endpoint checks ownership, publication, visibility and confirmation before storing a public owner note. System events and ordinary notes stay private.
3. `publicRoutes` in `server/src/public/status.ts` runs before session middleware. It maps the slug to an owner and restricts the query to that owner's published, unarchived services. `statusRows` builds a new response from the public label, derived status, last check time and approved note text and times. It counts an unresolved manual incident when deciding whether a healthy service is Monitoring.
4. `PublicStatus` in `client/src/pages/PublicStatus.tsx` is outside the private application shell. Its request omits credentials. React renders the updates as text. The public API returns 404 if there are no visible rows.
5. The A14 test in `server/tests/dashboard.test.ts` checks the entire response shape. `scripts/dashboard-smoke.mjs` checks both JSON and rendered text for private markers, then verifies unpublishing and the owner's republication preview.
