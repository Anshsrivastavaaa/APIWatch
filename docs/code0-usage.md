# Run now trace and independent review

## Implementation trace

1. In `client/src/pages/Detail.tsx`, **Run now** calls the `run` mutation. `request` in `client/src/api/index.ts` sends JSON and the custom header. Vite forwards the same-origin request to Express.
2. `createApp` in `server/src/app.ts` applies origin and Mongo-backed session middleware. `authenticated` obtains the owner from the session.
3. In `server/src/routes/services.ts`, the checks POST validates the body and ID, applies the rate limit and calls `runCheck` with a manual trigger and the session owner.
4. `createRunner` in `server/src/monitoring/runCheck.ts` supplies `runCheck`. It takes the shared guard before loading the owned service, checks eligibility, resolves the configured target and generates one run ID. The scheduler uses the same runner and guard.
5. `probe` in `server/src/monitoring/probe.ts` makes the HTTP request outside the transaction. `validateResponse` checks the JSON field. The loopback listener lives in `server/src/demo/fixture.ts`.
6. The transaction reads the service and active automatic incident, inserts the check, saves the service and calls `observeIncident` in `server/src/incidents/lifecycle.ts`. The API returns 201 only after commit. The UI updates the cached service and refreshes services, incidents and check history. The history GET reads the newest 100 unexpired checks for the current configuration.

## Ansh’s independent entry

This section is reserved for Ansh. The trace above describes the implementation and makes no claim about a separate Code0 conversation.

| Item | Personal record |
|---|---|
| Prompt actually used | Pending |
| Code0 suggestion | Pending |
| Comparison with the running code, Network panel and MongoDB | Pending |
| Decision and rationale | Pending |
| Actual result, timestamp and check ID | Pending |

## Publication code path

This is an implementation reference. Ansh's independent Code0 activity has not been recorded.

1. `Sharing` in `client/src/components/Sharing.tsx` requests an authenticated preview and sends a public label plus explicit confirmation. The service PATCH validates that request under the owner's service guard.
2. `PublicUpdate` uses a separate empty draft. The incident update endpoint checks ownership, publication, visibility and confirmation before storing a public owner note. System events and ordinary notes stay private.
3. `publicRoutes` in `server/src/public/status.ts` runs before session middleware. It maps the slug to an owner and restricts the query to that owner's published, unarchived services. `statusRows` builds a new response from the public label, derived status, last check time and approved note text and times. It counts an unresolved manual incident when deciding whether a healthy service is Monitoring.
4. `PublicStatus` in `client/src/pages/PublicStatus.tsx` is outside the private application shell. Its request omits credentials. React renders the updates as text. The public API returns 404 if there are no visible rows.
5. The A14 test in `server/tests/dashboard.test.ts` checks the entire response shape. `scripts/dashboard-smoke.mjs` checks both JSON and rendered text for private markers, then verifies unpublishing and the owner's republication preview.
