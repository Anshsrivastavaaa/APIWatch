# Pulse verification record

[README](../README.md) · [Code0 usage](code0-usage.md) · [Developer walkthrough](#developer-walkthrough) · [Acceptance matrix](#acceptance-matrix) · [Reviewed source](https://github.com/Anshsrivastavaaa/APIWatch/tree/7ad0b8ebbbd5220d8a2af79787292712bea45880)

## Developer walkthrough

On 20 December 2026, I independently tested the three behaviors described in [How I used Code0](code0-usage.md) in the browser. I used `demo-courses` for both monitors and recorded the times shown in the app. The [README captures](../README.md#demo-captures) and automated tests come from separate sessions.

| Time | Monitor | Observation |
|---|---|---|
| 20:25:21 and 20:25:54 | LLM API | I set the rule to expect an array named `LLM`. The scheduled and manual checks both returned HTTP 200 and failed with `MISSING_FIELD`. The service was Degraded with no open incident. |
| 20:29:18 | Courses API | A scheduled check passed with `courses` as an array. |
| 20:29:40–20:29:42 | Courses API | I selected **Wrong type** and ran three checks. All returned HTTP 200 with `courses` set to null. The third opened a high-severity incident for `WRONG_TYPE` at 20:29:42. |
| 20:29:43 | Courses API | After the fourth failure, I saw that Courses API was Down. One incident was still in Investigating, and the pass rate was 20% (one pass in five checks). |
| 20:30:43 | Courses API | I saw the service return to Healthy. The timeline showed the system moving the incident to Monitoring. |
| 20:31:26 | Courses API | I confirmed resolution and checked that the timeline credited the owner. The service stayed Healthy and the incident showed Resolved. |

From those timestamps, I calculated 61 seconds from detection to recovery and another 43 seconds until I confirmed resolution. That gives **1 minute 44 seconds** from opening to closure. The [duration display](../client/src/components/Feedback.tsx) shows whole minutes for this range (`1m`). The [screenshot timeline](screenshots/resolved.png) shows a different, ten-second incident.

## Release verification

### Review on 21 December 2026

The local review used the installed dependencies. In the restricted shell, both browser suites stopped during app startup before any browser assertions ran. I ran both suites separately in my terminal and recorded the successful results below.

| Check | Result | Evidence |
|---|---|---|
| Dependencies | Passed an offline dry run | `npm.cmd ci --dry-run --ignore-scripts --offline --no-audit --no-fund` exited successfully. A fresh install was outside this check. |
| Static checks | Passed | `npm.cmd run lint` and `npm.cmd run typecheck` exited successfully for the project. |
| Production builds | Both workspaces passed | The client used [Vite’s runner loader](#windows-build-verification). The server used its regular TypeScript build. |
| MongoDB | Passed | `npm.cmd run db:check` verified a writable primary and committed a transaction in each of the two isolated review databases. |
| Vitest | 50 tests passed in five files | `npm.cmd test` completed against the local replica set. |
| Monitoring | Passed in my terminal | All nine manual results matched MongoDB. Two scheduled checks completed with Chrome closed. |
| Dashboard | Passed in my terminal | `npm.cmd run smoke:dashboard` passed at 1440 px and 390 px. |

**Monitoring.** When I ran `npm.cmd run smoke`, the first check survived a refresh, a Node restart and a new sign-in. A second browser session could not read or run the service. The nine manual results followed the [expected order](#browser-and-database-comparison), including four consecutive `WRONG_TYPE` failures.

With Chrome closed, scheduled checks completed at 18:43:34.649 and 18:43:44.707 UTC on 20 December (10.058 seconds apart). Reopening Chrome showed the second check’s MongoDB ID. The service was then archived.

**Dashboard.** At both widths the browser verified owner actions, keyboard focus, a gap in the latency chart after a timeout and a 66.7% pass rate (2/3). It also checked the visitor response for private data, the republication preview, the public API’s 404 after unpublishing and account isolation after switching users. I ran `npm.cmd run db:down` and confirmed that MongoDB stopped.

### Windows build verification

The default `npm.cmd run build` failed in a restricted Windows shell because Vite could not read a parent directory while resolving [the client configuration](../client/vite.config.ts). Both workspace builds passed without elevated permissions using these commands from the repository root.

```powershell
npm.cmd run build --workspace @pulse/client -- --configLoader runner
npm.cmd run build --workspace @pulse/server
```

The client passed `tsc --noEmit` and Vite 7.3.8 produced the production bundle with the runner loader. The server passed `tsc -p tsconfig.build.json`. The loader option applies only to this client build. It leaves the default build and browser scripts unchanged.

### Historical runs on 20 December 2026

The [Windows verification record](https://github.com/Anshsrivastavaaa/APIWatch/blob/7ad0b8ebbbd5220d8a2af79787292712bea45880/docs/testing.md#clean-setup-and-fixes) and a separate Linux report both describe successful automated runs on 20 December 2026. The Linux report identifies `7ad0b8e` as its source. That revision contains 72 tracked files, including the five demo screenshots. The following table summarizes those historical runs.

| Check | Reported outcome |
|---|---|
| Installation | `npm ci` installed the root lockfile on Node 22.19.0 and npm 10.9.3 with an ESLint 9 deprecation warning. |
| Database | A second `npm run db:up` reused the local primary. `npm run db:check` committed transactions in both configured databases. |
| Startup | `npm run dev` served the login page. `GET /api/health` through Vite returned HTTP 200 and `{"data":{"ready":true}}`. |
| Static checks and builds | Lint, both workspace type checks and the client and server builds passed. |
| Vitest | `npm test` passed 50 tests across five files. |
| Monitoring smoke | Nine manual observations matched MongoDB. Scheduled checks ran with the browser closed. |
| Dashboard smoke | Both 1440 px and 390 px passed the owner, visitor, keyboard focus and account-switching checks. |

### Clean setup and fixes

- **Windows.** The original run used MongoDB Community Server 8.0.13 and Chrome 159. An initial connection failure could leave the driver closed during cold startup. The [launcher](../scripts/db.mjs) now calls `local.connect()` before each ping.
- **Linux.** The separate report describes Debian, MongoDB 7.0.14 and headless Chromium 158 after MongoDB 8 failed to initialize there. It mentions extra MongoDB flags and a locally supplied browser binary. These are environment-specific details. `MONGOD_BIN` accepts an executable path, and [the browser script](../scripts/smoke.mjs) passes `PULSE_BROWSER` as a Playwright channel. Neither variable supplies arbitrary command-line flags. The external setup and run logs are unavailable for independent verification.
- **Scope.** The documented checks use a single-node replica set and loopback HTTP. They do not establish behavior on Atlas, Edge, a remotely hosted instance or multiple scheduler processes.

### Reproduce the results

Follow [local setup](../README.md#run-locally), then run the [verification commands](../README.md#verify) from the repository root. Keep MongoDB running. Use disposable test data and reserve ports 15173, 14000 and 14010 for the browser scripts. They start their own app processes and must run sequentially.

| Command | What it exercises |
|---|---|
| `npm run lint` | ESLint with zero warnings allowed |
| `npm run typecheck` | TypeScript in the client and server workspaces without emitting files |
| `npm test` | One Vitest run with file parallelism disabled. The integration suites use Supertest sessions, MongoDB and loopback HTTP. Monitoring and dashboard tests advance an injected clock. |
| `npm run build` | Client type check and Vite build, then server TypeScript compilation in workspace order |
| `npm run smoke` | Browser persistence, account isolation, incident forms and the live scheduler |
| `npm run smoke:dashboard` | Dashboard and sharing workflows at two widths, including a timeout gap in the latency chart, focus restoration, unpublishing and account switching |

The [database guard](../server/src/config/env.ts) requires a test database ending in `_test` and rejects the application database. With the default configuration, foundation and dashboard tests use `pulse_test`, monitoring uses `pulse_monitoring_test` and both browser suites use `pulse_browser_test`. Browser runs leave disposable records there. Their screenshots go to ignored `test-results/`, separate from the [tracked demo images](screenshots/).

### Browser and database comparison

[Monitoring smoke](../scripts/smoke.mjs) starts with the scheduler disabled. It checks that the first manual result keeps its ID and timestamp after reload, Node restart and signing back in. A second account receives 404 for the first owner’s service, history and run requests. After logout the protected service request returns 401.

| Manual observation | Demo response | Expected outcome |
|---|---|---|
| 1 | HTTP 200, `courses` is an array | Pass |
| 2–5 | HTTP 200, `courses` is null | Four `WRONG_TYPE` failures. Observation 4 opens an incident and observation 5 returns the same ID. |
| 6 | HTTP 200, array restored | Pass. Recovery moves the incident to Monitoring. The owner then confirms resolution. |
| 7 | HTTP 503 | `HTTP_STATUS` |
| 8 | Reply delayed beyond the deadline | `TIMEOUT` |
| 9 | HTTP 200, valid array | Pass |

The script compares each response with MongoDB by check ID, run ID, timestamp, trigger, HTTP status, pass flag, reason and observed type. It then closes the browser, restarts the app with the ten-second demo schedule and waits for two passing scheduled checks at least ten seconds apart. On reopening, the newest visible ID and timestamp must match MongoDB.

The separate [dashboard smoke](../scripts/dashboard-smoke.mjs) checks the public JSON and rendered text for private data. After unpublishing the last service, it reloads the visitor page and expects a 404 **from the public API**. It also checks that the owner can preview the previous approved message before republishing.

### Direct API replay

A separate report describes a client calling Express with the scheduler disabled, outside the checked-in Vitest and Playwright suites. It reports six stored checks and one incident. One manual pass survived a restart, four `WRONG_TYPE` failures opened a single incident on failure three, and a final pass allowed confirmation. Premature closure returned 409 and confirmation after recovery returned 200.

The standalone client and its database snapshot are unavailable for replay. The [foundation tests](../server/tests/foundation.test.ts), [monitoring tests](../server/tests/monitoring.test.ts) and browser comparison above independently exercise the corresponding behaviors. Each run creates new IDs.

### Acceptance matrix

These are the **original Windows results**. The IDs group requirements across tests and walkthroughs. They do not correspond one-to-one with Vitest cases. The sources are the [configuration](../server/tests/config.test.ts), [foundation](../server/tests/foundation.test.ts), [probe](../server/tests/probe.test.ts), [monitoring](../server/tests/monitoring.test.ts) and [dashboard](../server/tests/dashboard.test.ts) suites plus the browser scripts above.

| ID | Expected | Observed | Evidence | Verdict |
|---|---|---|---|---|
| A01 | Login succeeds, old cookies fail, hashes stay private | Logout and rotation invalidated the old cookies with 401. The new session worked. JSON contained only ID, email and status slug. | Foundation A01, browser sign-in | PASS |
| A02 | No access to another owner's data | Owner B received 404 on service, run, edit, incident and sharing requests. Lists, counts and samples stayed empty. No extra probe ran. | A02 in all three integration suites | PASS |
| A03 | Reject unknown or raw targets, unsafe rules, redirects and oversized bodies | Invalid requests returned 400 before GET. The redirect destination was untouched. 65,536 bytes passed and 65,537 returned BODY_LIMIT. | Foundation F01, monitoring A03, probe boundary tests | PASS |
| A04 | Validate the status before the optional JSON rule | Status-only 200, valid types and an empty array passed. Missing field, null, malformed JSON and text responses produced MISSING_FIELD, WRONG_TYPE, INVALID_JSON and CONTENT_TYPE respectively. | Probe cases, monitoring A04, [failed check](screenshots/failed.png) | PASS |
| A05 | Store a single observation for each target error and allow recovery | 503, a stalled endpoint and a closed port gave HTTP_STATUS, TIMEOUT and NETWORK. A later healthy result passed. | Monitoring A05 covers all three errors. Browser smoke covers 503 and timeout. | PASS |
| A06 | A pass resets the streak | The sequence produced 1, 2, 0, 1, 2 with zero incidents. | Monitoring A06 | PASS |
| A07 | One incident opens on failure three | Third failure opened one high-severity incident. The fourth returned its ID. The database rejected a duplicate active automatic incident. | Monitoring A07 and unique index test, [browser sequence](../scripts/monitor-smoke.mjs) | PASS |
| A08 | Recover, relapse, recover and confirm once | One ID survived two recoveries and one regression. A single closure succeeded. Premature, paused, stale and duplicate confirmations returned 409. | Monitoring A08, [recovery](screenshots/recovery.png) and [closure](screenshots/resolved.png) | PASS |
| A09 | Manual and automatic incidents remain independent | Two manual issues stayed open during automatic recovery. Invalid jumps and edits to closed incidents failed. Empty reasons failed validation. | Monitoring A09, dashboard U02, manual browser forms | PASS |
| A10 | Overlap makes one request and releases the guard | A scheduled slow GET saved one timeout. The competing manual run received 409 CHECK_IN_PROGRESS. A subsequent healthy run succeeded. | Both monitoring A10 cases, recorded fixture hit count | PASS |
| A11 | Respect pauses, new configuration, restart and archive | Paused and archived services stayed idle. Resume was due immediately. A changed rule reset metrics. Restart kept history and a 90-second jump yielded one catch-up. | Monitoring A11, browser restart and archive | PASS |
| A12 | Atomic rollback and safe retry | Service write failure after insertion and incident write failure after service save preserved two earlier checks, the original service and no incident. Retry succeeded after ten seconds. Transaction retry used one GET and one run ID. | Both monitoring A12 cases | PASS |
| A13 | Empty state, 2/3 pass rate and read-time expiry | The empty dashboard showed no checks. Two passes in three checks gave 66.7%. Advancing the clock removed all three from the metric while all three still existed in storage. | Dashboard A13, dashboard browser suite | PASS |
| A14 | Expose only approved public content | Exact anonymous JSON and rendered page omitted private markers, email, IDs, target and internal title. A signed-out visitor saw one approved update. After unpublishing, the public GET returned 404. | Dashboard A14/U04, [visitor view](screenshots/public.png) | PASS |
| A15 | Browser closure leaves checks running | With Chrome closed, the scheduler stored checks at 08:01:41.039 and 08:01:51.087 UTC. Reopened history matched the second ID and MongoDB completion time. | [Smoke script](../scripts/smoke.mjs), scheduled phase | PASS |
| A16 | A new checkout and account work on desktop and mobile | Fresh npm installation, cold start and readiness worked. Disposable accounts exercised 1440 and 390 px with no horizontal overflow or author credentials. | Windows setup record and [dashboard smoke](../scripts/dashboard-smoke.mjs) | PASS |

### Additional regression checks

| ID | Expected | Observed | Evidence | Verdict |
|---|---|---|---|---|
| F01 | Invalid input makes no outbound request | Empty names, URLs, unapproved targets and nested rules failed before any fixture hit. | Foundation F01 | PASS |
| F02 | Persist one safe observation through reload and restart | The first manual result at 08:01:26.100 UTC matched the row by ID and time, remained the sole check after restart and survived a new login. Session, unique and TTL indexes were present. | Both foundation F02 cases and smoke | PASS |
| F03 | Failed inserts leave service and history intact | A duplicate run ID caused a 503. Both snapshots were unchanged. The next run returned 201. | Foundation F03 | PASS |
| U01 | Weight pass rate by sample count and break missing responses in charts | 1/1 plus 1/3 yielded 50% across pages. A 102-row service contributed 100 samples. A real timeout split the SVG line into two subpaths. | Both dashboard U01 cases and browser chart assertion | PASS |
| U02 | Respect open manual issues and freshness | A healthy service with an open manual incident stayed in Monitoring. One millisecond beyond freshness gave Unknown. Pause took priority. | Dashboard U02 | PASS |
| U03 | Private workflow works at both widths | Create, edit, pause, run, note, resolve, search, filter and archive passed. Focus returned after Escape. Validation and disabled actions worked. | Dashboard smoke at 390 and 1440 px | PASS |
| U04 | Hide foreign, archived and unpublished content | The preview retained the earlier approved update. Archiving excluded the service. The public GET returned 404 after the last service was unpublished. Account switching and Back did not reveal the previous owner. | Dashboard A02, A14/U04, archive test and browser suite | PASS |
