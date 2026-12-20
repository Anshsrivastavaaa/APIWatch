# Pulse test evidence

## Release verification

**Application checks passed. Submission is on HOLD.** All 16 acceptance cases and seven earlier F/U cases passed in automation. No features were deferred. The [Code0 activity record](code0-usage.md) lacks the three to five required exchanges and independent observations. The developer’s own walkthrough and explanation are still unverified. Earlier sections below are historical checkpoints.

### Clean setup and fixes

On 20 December 2026 the original tree matched `8bdda35`, without staged, unstaged or untracked work. The baseline ran in a separate local clone. Its 50 tests and both browser suites passed after a database startup retry. The corrected application and test scripts were then cloned from `68c31a51abe94cafe6fea67db7fc6c0ba664bdef` using `git clone --no-local`. Neither clone inherited a database directory or an environment file.

| ID | Expected | Observed | Evidence | Verdict |
|---|---|---|---|---|
| Setup | First startup works with MongoDB stopped | The baseline started a listener but timed out waiting for it. A failed implicit connection left the driver reporting `MongoTopologyClosedError` on retry. Explicitly connecting before each ping fixed the cold start. A second startup reused the same instance. | `56090b4`, [db.mjs](../scripts/db.mjs), two successful `npm run db:up` calls | PASS |
| Install | Lockfile installs on Node 22.19.0 and npm 10.9.3 | The initial restricted shell could not read the Windows npm cache. With cache access, the baseline install reported three critical dependency findings through the old MongoDB driver. The new clone installed 424 packages and audited 433 with zero findings. ESLint 9.39.5 still emits a deprecation warning. | `npm ci`, `npm ls mongodb mongoose connect-mongo`, root lockfile | PASS |
| Database | Fresh secret, isolated replica set and transaction support | The launcher created a new configuration and a writable MongoDB 8.0.13 rs0 under the clone. Both application and test transaction probes committed. The smoke and monitoring suites used separate test databases. | `npm run db:check`, [configuration tests](../server/tests/config.test.ts) | PASS |
| Server | README commands start a working app | Vite served the UI at 127.0.0.1 on port 5173. The proxied health request returned HTTP 200 with `data.ready` true. | `npm run dev`, `GET /api/health` | PASS |
| Root checks | All four root scripts exit 0 | Zero lint warnings, both workspaces typechecked, 50 tests passed in five files and both production builds completed. | `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` | PASS |
| Browser | Both full workflows exit 0 | Chrome 159.0.8154.110 passed the manual and scheduled workflow, desktop and phone walkthroughs, and signed-out checks. | `npm run smoke`, then `npm run smoke:dashboard` | PASS |

The driver update aligns MongoDB 7.9.1, Mongoose 9.13.6 and connect-mongo 6.0.0 on one driver. The incident ownership and dashboard cleanup queries use typed service IDs. The original npm report linked the [SRV](https://github.com/advisories/GHSA-qmhq-mh7j-xr7c), [timeout](https://github.com/advisories/GHSA-77w5-j825-v4qm) and [OIDC](https://github.com/advisories/GHSA-c5cf-gf4q-92vj) advisories. The audit result describes the installed dependency tree at the time of verification.

### Acceptance matrix

The evidence below refers to the [foundation](../server/tests/foundation.test.ts), [probe](../server/tests/probe.test.ts), [monitoring](../server/tests/monitoring.test.ts) and [dashboard](../server/tests/dashboard.test.ts) suites. Vitest runs serially. Supertest uses independent sessions. Time-sensitive cases advance an injected clock. Timers are off except for scheduler exercises. The browser scripts use actual HTTP and MongoDB, with the automatic timer disabled during deterministic checks.

| ID | Expected | Observed | Evidence | Verdict |
|---|---|---|---|---|
| A01 | Login succeeds, old cookies fail, hashes stay private | Logout and rotation invalidated the old cookies with 401. The new session worked. JSON contained only ID, email and status slug. | Foundation A01, browser sign-in | PASS |
| A02 | No access to another owner's data | Owner B received 404 on service, run, edit, incident and sharing requests. Lists, counts and samples stayed empty. No extra probe ran. | A02 in all three integration suites | PASS |
| A03 | Reject unknown or raw targets, unsafe rules, redirects and oversized bodies | Invalid requests returned 400 before GET. The redirect destination was untouched. 65,536 bytes passed and 65,537 returned BODY_LIMIT. | Foundation F01, monitoring A03, probe boundary tests | PASS |
| A04 | Check status and optional JSON independently | Status-only 200, valid types and an empty array passed. Missing field, null, malformed JSON and text responses produced MISSING_FIELD, WRONG_TYPE, INVALID_JSON and CONTENT_TYPE respectively. | Probe cases, monitoring A04, [failed check](screenshots/failed.png) | PASS |
| A05 | Store a single observation for each target error and allow recovery | 503, a stalled endpoint and a closed port gave HTTP_STATUS, TIMEOUT and NETWORK. A later healthy result passed. | Monitoring A05, nine-row browser comparison | PASS |
| A06 | A pass resets the streak | The sequence produced 1, 2, 0, 1, 2 with zero incidents. | Monitoring A06 | PASS |
| A07 | One incident opens on failure three | Third failure opened one high-severity incident. The fourth returned its ID. The database rejected a duplicate active automatic incident. | Monitoring A07 and unique index test, [browser sequence](../scripts/monitor-smoke.mjs) | PASS |
| A08 | Recover, relapse, recover and confirm once | One ID survived two recoveries and one regression. A single closure succeeded. Premature, paused, stale and duplicate confirmations returned 409. | Monitoring A08, [recovery](screenshots/recovery.png) and [closure](screenshots/resolved.png) | PASS |
| A09 | Manual and automatic incidents remain independent | Two manual issues stayed open during automatic recovery. Invalid jumps and edits to closed incidents failed. Empty reasons failed validation. | Monitoring A09, dashboard U02, manual browser forms | PASS |
| A10 | Overlap makes one request and releases the guard | A scheduled slow GET saved one timeout. The competing manual run received 409 CHECK_IN_PROGRESS. A subsequent healthy run succeeded. | Both monitoring A10 cases, recorded fixture hit count | PASS |
| A11 | Respect pauses, new configuration, restart and archive | Paused and archived services stayed idle. Resume was due immediately. A changed rule reset metrics. Restart kept history and a 90-second jump yielded one catch-up. | Monitoring A11, browser restart and archive | PASS |
| A12 | Atomic rollback and safe retry | Service write failure after insertion and incident write failure after service save preserved two earlier checks, the original service and no incident. Retry succeeded after ten seconds. Transaction retry used one GET and one run ID. | Both monitoring A12 cases | PASS |
| A13 | Empty state, 2/3 pass rate and read-time expiry | No checks became 66.7% with three samples. Advancing the clock removed all three from the metric while all three still existed in storage. | Dashboard A13, dashboard browser suite | PASS |
| A14 | Expose only approved public content | Exact anonymous JSON and rendered page omitted private markers, email, IDs, target and internal title. A signed-out visitor saw one approved update. Unpublishing returned 404. | Dashboard A14/U04, [visitor view](screenshots/public.png) | PASS |
| A15 | Browser closure leaves checks running | With Chrome closed, the scheduler stored checks at 08:01:41.039 and 08:01:51.087 UTC. Reopened history matched the second ID and MongoDB completion time. | [Smoke script](../scripts/smoke.mjs), scheduled phase | PASS |
| A16 | A new checkout and account work on desktop and mobile | Fresh npm installation, cold start and readiness worked. Disposable accounts exercised 1440 and 390 px with no horizontal overflow or author credentials. | Clean setup above and [dashboard smoke](../scripts/dashboard-smoke.mjs) | PASS |

### Earlier regressions

| ID | Expected | Observed | Evidence | Verdict |
|---|---|---|---|---|
| F01 | Invalid input makes no outbound request | Empty names, URLs, unapproved targets and nested rules failed before any fixture hit. | Foundation F01 | PASS |
| F02 | Persist one safe observation through reload and restart | The first manual result at 08:01:26.100 UTC matched the row by ID and time, remained the sole check after restart and survived a new login. Session, unique and TTL indexes were present. | Both foundation F02 cases and smoke | PASS |
| F03 | Failed inserts leave service and history intact | A duplicate run ID caused a 503. Both snapshots were unchanged. The next run returned 201. | Foundation F03 | PASS |
| U01 | Weight pass rate by sample count and break missing responses in charts | 1/1 plus 1/3 yielded 50% across pages. A 102-row service contributed 100 samples. A real timeout split the SVG line into two paths. | Both dashboard U01 cases and browser chart assertion | PASS |
| U02 | Respect open manual issues and freshness | A healthy service stayed Monitoring until manual closure. One millisecond beyond freshness gave Unknown. Pause took priority. | Dashboard U02 | PASS |
| U03 | Private workflow works at both widths | Create, edit, pause, run, note, resolve, search, filter and archive passed. Focus returned after Escape. Validation and disabled actions worked. | Dashboard smoke at 390 and 1440 px | PASS |
| U04 | Hide foreign, archived and unpublished content | The preview retained the earlier approved update. Archiving excluded the service. Removing the final service produced 404. Account switching and Back did not reveal the previous owner. | Dashboard A02, A14/U04, archive test and browser suite | PASS |

### Replaying the evidence

The primary smoke test compared all nine browser responses with MongoDB by check ID, run ID, time, trigger, status, pass flag, reason and observed type. In order, the results were a pass, four WRONG_TYPE failures, a pass, HTTP_STATUS, TIMEOUT and a final pass. The same status code of 200 passed for an array and failed for null.

The separate [README walkthrough](../README.md#reproduce-an-incident) used the normal 60-second scheduler. It started with a scheduled pass and made five manual checks. [The dashboard](screenshots/dashboard.png) displayed 33.3% (2/6). The anonymous page showed Monitoring after recovery and Operational after owner confirmation. Unpublishing returned 404. The test then archived the service and signed out. All visible notes are synthetic. No production accounts or outside targets were used.

### Release review

| ID | Expected | Observed | Evidence | Verdict |
|---|---|---|---|---|
| Documentation | Setup, architecture, demo, limits and evidence are available locally | All local Markdown targets and anchors resolved. Five Chrome captures show the same disposable service with no account header, email, credentials or unrelated windows. | [README](../README.md), [screenshots](screenshots/) | PASS |
| Repository | Review tracked files and reachable history for private artifacts | File inventory and a pattern scan of paths, commit messages and text blobs found no credentials, environment files containing secrets, local plans or database files. The only local-plan matches were ignore rules. The PNGs contained image data and no text metadata. | `git ls-files`, `git rev-list --objects --all`, `git check-ignore`, visual inspection | PASS |
| Code0 | Three to five genuine exchanges with independent verification | A saved plan was available. No complete prompt, reply and personal test records were supplied. | [Activity log](code0-usage.md) | UNVERIFIED |
| Personal review | Developer reproduces and explains the demo | The automated walkthrough passed. Independent personal evidence remains outstanding. | [Reproduction instructions](../README.md#reproduce-an-incident) | UNVERIFIED |
| Public release | Reviewer can access the candidate and demo links signed out | The public main branch showed one commit and only LICENSE at review time. The release candidate remains local pending review. | Signed-out Chrome check on 20 December 2026 | UNVERIFIED |

## Foundation verification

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

## Monitoring and incidents

Baseline `9f6e3b5c60eca41831ffaafc2c803609637018e7` matched the handoff. The working tree was clean. All 27 foundation tests passed before changes. Verification ran on 20 December 2026 India time using Windows, Node 22.19.0, MongoDB 8.0.13, rs0 and Chrome. Test traffic stayed on loopback. The optional operator-configured HTTPS target was tested for validation and isolation without sending external requests.

`server/tests/monitoring.test.ts` uses an injected clock, Supertest session agents, isolated MongoDB records and a real HTTP fixture. Scheduler tests explicitly advance due scans. `scripts/smoke.mjs` uses a separate browser test database and runs the actual timer only for its browser-closed phase. The incident form interactions are in `scripts/monitor-smoke.mjs`.

| ID | Expected | Observed | Evidence | Verdict |
|---|---|---|---|---|
| A01 | Session rotation and logout continue to work | Invalidated cookies failed. Signing in again reopened the original service. | `foundation.test.ts` A01 and browser smoke | PASS |
| A02 | Other accounts cannot read, probe, change or count private records | B got 404 for service changes, demo controls, checks, incident details, updates and transitions. Lists were empty. No extra probe ran. | A02 in both integration suites and separate Chrome contexts | PASS |
| A03 | Only approved IDs, safe rules and bounded responses | Unknown targets, URLs and nested rules returned 400. Redirects were not followed. 64 KiB passed and 64 KiB plus one byte failed. Non-demo mode changes returned 409. | A03, `probe.test.ts`, F01 and `config.test.ts` | PASS |
| A04 | Validate the specified status and optional JSON field | Status-only and empty array passed. Missing fields, explicit null, invalid JSON and invalid content types produced distinct reasons. The UI showed HTTP 200 alongside the null mismatch. | A04, `probe.test.ts`, `test-results/failed.png` | PASS |
| A05 | Persist target failures and allow recovery | 503, stalled response and closed port each stored one observation with HTTP_STATUS, TIMEOUT or NETWORK. The following success restored Healthy. | A05 and history read | PASS |
| A06 | A success interrupts the failure streak | Streaks were 1, 2, 0, 1, 2 with zero incidents. | A06 | PASS |
| A07 | Open one high-severity incident on failure three | Failure three returned Down and Investigating. Failure four retained the same ID. MongoDB also rejected a duplicate active automatic incident outside the runner. | A07/A08 sequence and partial unique index test | PASS |
| A08 | Recovery, relapse, recovery and owner closure reuse one incident | Eight checks yielded streaks 0, 1, 2, 3, 4, 0, 1, 0. Timeline contained one opening, two recoveries, one regression and one closure. Stale, paused and premature closure returned 409. A later outage got a new ID. | A07/A08, A08 freshness test and Chrome confirmation | PASS |
| A09 | Keep manual and automatic lifecycles independent | Two manual incidents coexisted with one automatic incident. Invalid moves, empty reasons and public notes failed. Valid private notes and severity edits persisted. No owner transition changed measured health. | A09 and browser form flow | PASS |
| A10 | Serialize competing work and cap scheduled probes at four | One slow GET, one stored timeout and 409 CHECK_IN_PROGRESS for competing Run now. Schedule, edits, archive, notes and transitions respected the guard. Next run succeeded. Five due services started four then one. | Both A10 tests and concurrency cap test | PASS |
| A11 | Pause, resume, rename, reset configuration, restart and archive correctly | Paused and archived services stayed idle. Resume was immediately due. Rename kept history. Rule edit began a new window. A 90-second clock jump caused one catch-up. Node restart reset the fixture to healthy. Archive retained stored records. | A11, A09 and browser restart | PASS |
| A12 | Atomic rollback, delayed retry and no repeated HTTP on transaction retries | Forced service and incident write failures left both prior checks and service unchanged with zero incidents. No scheduled retry at 9,999 ms. Retry at 10,000 ms succeeded. A transient transaction error reused one run ID and one GET across two insertion attempts. | A12 rollback and retry tests, F03 duplicate insert regression | PASS |
| A15 | Run without an open browser and show the stored completion time | With Chrome closed, checks completed at 22:57:08.215 and 22:57:18.250 UTC on 19 December. Reopened Chrome matched MongoDB check `6b270bce78e72b23c2bef757` and the service timestamp. | `npm run smoke`, browser restart and direct database reads | PASS |
| Retention | Page-independent pass rate and seven-day check retention | 101 samples yielded 50 passes in the newest 100 across pages. Advancing to expiry hid all checks and retained the incident timeline. | Monitoring window test | PASS |
| Foundation smoke | One manual check survives refresh, restart and login with timer disabled | Chrome and MongoDB matched ID `6b270bbce2d6ddd71fb4e5ac` at `2026-12-19T22:57:00.512Z`. | `npm run smoke` | PASS |
| Root checks | Lint, strict types, isolated tests and both builds pass | Zero lint warnings, both typechecks clean, 43 tests passed in four files, client and server built. | `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` | PASS |

**READY for review.** The earlier browser test used an imprecise selector for the service picker. The corrected test selects the combobox by role and checks the actual service ID. Two complete runs passed. The deliberate F03 failure logs a safe retry message and request ID. Screenshots are local and ignored. Ansh’s predictions, independent checks and Code0 activities remain unverified. Further implementation is on hold for review.

## Dashboard and public status

Verified on 20 December 2026 on Windows with Node 22.19.0, npm 10.9.3, MongoDB 8.0.13 rs0 and headless Chrome. Baseline `7cb5fe1490c4676cf105a11bac77dae46128bb93` matched the handoff and had a clean working tree. The initial 43 tests passed, including the real healthy, failure, recovery and relapse sequence, before view changes.

The API evidence below comes from `server/tests/dashboard.test.ts` and the earlier integration suites. The two browser widths use independent disposable accounts in the browser test database and real loopback HTTP probes. Publication was exercised only on local test fixtures. The visitor context made no private API requests. No live account was published.

| ID | Expected | Observed | Evidence | Verdict |
|---|---|---|---|---|
| A02 | Other owners cannot access records, previews, edits, checks or aggregates | B's dashboard returned zero totals, no samples, services or incidents. B received 404 for A's preview, publication and note requests. Prior ownership tests passed again. | A02 in dashboard, monitoring and foundation suites | PASS |
| A13 | Empty samples, 2/3 and read-time expiry | Chrome displayed No checks yet, then 66.7% with 2/3. At expiry, the dashboard excluded all three still-stored rows. Changing the expected status reset the sample window. | A13 and `npm run smoke:dashboard` | PASS |
| A14 | Explicit approval and a narrow anonymous response | The complete JSON matched only label, derived status, last check time and approved text and times. Private marker, titles, email, service ID, incident ID, target and technical details were absent. Chrome showed literal markup as text. Responses used no-store. | A14/U04, `scripts/dashboard-smoke.mjs`, local `public-390.png` and `public-1440.png` | PASS |
| U01 | Combine unequal sample counts, cap per service, preserve the metric across pages and break the chart at timeouts | 1/1 plus 1/3 yielded 2/4 or 50%. Empty service added zero samples. A separate 102-row service contributed only its latest 100. A real timeout between two passes produced two separate SVG subpaths and retained its measured duration. | Both U01 cases, browser chart assertion and `latency-390.png` | PASS |
| U02 | Manual incidents remain relevant after automatic resolution. Staleness and pause take priority. | A fresh healthy service with a manual incident stayed Monitoring after automatic closure. Exactly at the freshness limit it remained Monitoring, then became Unknown one millisecond later. Pause took priority. Closing the manual incident and checking again yielded Operational. | U02 with clock injection and a real fixture | PASS |
| U03 | Operable owner controls at 390 and 1440 pixels | Both widths passed account creation, keyboard focus and Escape return, blank-name feedback, edit, pause, disabled actions, Run now, private note, resolution, search, health filter and confirmed archive. No page overflow at either width. Back navigation after switching accounts showed no previous service. | `npm run smoke:dashboard` and ignored captures in `test-results/` | PASS |
| U04 | Unpublished, private, archived and foreign data stay hidden. Preview previously approved updates. | Private notes and unpublished neighbors never appeared. Preview showed the earlier public message. Unpublishing the last service returned 404 and removed the message on reload. Archiving one of two published services left only the other visible. | A02, A14/U04, U04 archive test and `republish-390.png` | PASS |
| Regression | Earlier foundation and monitoring behavior remains intact | The same manual check survived restart and login. With Chrome closed, two scheduled checks completed at 07:12:18.494 and 07:12:28.555 UTC. Reopening matched MongoDB check `6b277fdc5f54873e3b682305`. | `npm run smoke` | PASS |
| Root checks | Clean install, lint, both strict workspaces, one isolated test run and both builds | Lockfile installed successfully. Lint and typecheck returned zero. All 50 tests in five files passed. Vite and the server build completed. | `npm ci`, `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` | PASS |

A browser rerun exposed a session observer issue during cache cleanup. The fix preserves the session listener while removing prior queries and mutation data. The browser harness now waits for the registration form before filling it and checks the visible Paused badge instead of the filter option. Both smoke commands passed after the corrections. The existing ESLint 9 deprecation warning remains during installation.

**READY for review.** No sharing features were deferred. Ansh’s independent checks and Code0 activity remain unverified. Stop here for review.
