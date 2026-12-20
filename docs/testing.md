# Foundation verification

Run on 20 December 2026, India time. Baseline `694b6f2a8237e50d0cd8ff23593e3b196a72be4f` was one commit ahead of origin/main. Untracked work included both workspace manifests and TypeScript settings, the root package and lockfile, ESLint, the database script, server configuration, models, access middleware and auth routes. There were no staged changes.

The verified environment used Windows, Node 22.19.0, npm 10.9.3, MongoDB 8.0.13 on the local rs0 primary, a separate pulse_test database and headless Chrome. All observations below are automated. No personal sign-off is implied.

## Independent first check

Before completing the remaining safeguards and integration suite, the browser registered a disposable account, selected the demo preset and clicked **Run now** once. The response, history UI and one MongoDB row matched on ID `6b2704ec54cc5a48c7fddb5a` and UTC time `2026-12-19T22:27:56.232Z`. The observation was HTTP 200, an array and Healthy. The same ID survived refresh and a fresh Node process.

## Acceptance evidence

| ID | Expected | Observed | Evidence | Verdict |
|---|---|---|---|---|
| A01 | A new session works, logout invalidates the old cookie and responses contain no hash | Registration and login returned only ID, normalized email and slug. Stored hash used Argon2id. Old cookies returned 401 after logout and rotation. | `server/tests/foundation.test.ts`, A01 and `npm run smoke` | PASS |
| A02 | Independent accounts cannot read or run one another's services | B had an empty list and got 404 on detail, history and run. The fixture count stayed unchanged and A still had one check. Logout returned B to 401. | Two Supertest agents in A02 and separate Chrome contexts in `scripts/smoke.mjs` | PASS |
| F01 | Blank names, raw URLs and unknown IDs fail before a request | All returned 400. The fetch spy and fixture counted zero new requests. No services were added. Privileged fields and nested rule paths also failed. | `server/tests/foundation.test.ts`, F01 | PASS |
| F02 | Ready database, working sign-in, real HTTP and one persistent observation without secrets or raw payloads | Local startup returned ready and served login. After clean install, Chrome and MongoDB agreed on exactly one HTTP 200 check, ID `6b2706918ca79268a7eb13f6`, at `2026-12-19T22:34:57.200Z`. Reload, Node restart and fresh sign-in kept it. Field checks verified the stored and returned projections. | `npm ci`, `npm run db:up`, `npm run db:check`, `npm run dev`, F02 tests and `npm run smoke` | PASS |
| F03 | Failed inserts leave service and history unchanged. Normal writes resume. | The test substituted an existing run ID on one insert after the service save. MongoDB rejected the duplicate. The API returned 503, both database snapshots matched, and the next run returned 201 with two total rows. | `server/tests/foundation.test.ts`, F03 | PASS |
| Storage | Separate database, unique and TTL indexes, private defaults, pagination and read-time expiry | Both database probes committed. The test guard refused matching names. Indexes were inspected directly. History defaulted to 25, rejected 101 and hid an expired row. | `config.test.ts` and F02 integration tests | PASS |
| Access | Prohibit untrusted mutations and concurrent probes | Wrong origin, missing custom header and non-JSON returned 403. Throttling returned 429. Overlap returned 409 and the lock released afterward. | `server/tests/foundation.test.ts` | PASS |
| HTTP | No forwarded credentials or redirects, bounded reads, valid JSON own fields | Local listeners verified the inclusive 64 KiB boundary and a stalled body with a shortened deadline. Invalid responses produced normalized reasons. An HTTP mismatch and a type mismatch each returned a stored 201 result. | `server/tests/probe.test.ts` and failed-observation integration test | PASS |
| UI | Show a readable result on desktop and mobile | Inspected Chrome at 1440×900 and 390×844. The result shows ID, local time, latency, status and field outcome. No horizontal overflow at 390 px. | `scripts/smoke.mjs`, ignored screenshots in `test-results/` | PASS |
| Lint | No warnings or errors | Exit 0 with zero warnings permitted | `npm run lint` | PASS |
| Types | Both strict workspaces pass | Client and server exited 0 | `npm run typecheck` | PASS |
| Tests | Single run against a real isolated replica set database | 27 passed across 3 files. Process exited 0. | `npm test` | PASS |
| Build | Emit both workspaces | Vite production build and server TypeScript compilation exited 0 | `npm run build` | PASS |

## Review status

**READY for independent review.** The personal browser exercise and Code0 comparison remain **UNVERIFIED** until Ansh performs and records them. Keep further implementation on hold pending review.

The clean install emitted a deprecation warning for ESLint 9.39.5. Lint still passed. MongoDB and Vite dependency versions were aligned to resolve conflicting types. Startup now waits for model initialization. The Windows sandbox blocked Vite from resolving the parent path, so the build and browser verification ran with approved local access. macOS, Linux and Atlas were documented but not exercised.
