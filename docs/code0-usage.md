# How I used Code0 to build Pulse

[Project overview](../README.md) · [Reproduce an incident](../README.md#reproduce-an-incident) · [My walkthrough](testing.md#developer-walkthrough)

I gave Code0 my implementation plan for Pulse in one request and used Codex through Code0 to build it. On 20 December 2026, I independently checked three parts of that build in the browser. I used the local `demo-courses` target so I could change the response and compare the check history with the incident timeline.

## 1. Catch errors in an HTTP 200 response

**How Code0 helped.** Code0 helped me implement the [HTTP and JSON checks](../server/src/monitoring/probe.ts) and the [demo server](../server/src/demo/fixture.ts). That gave me a way to change the JSON response while keeping the HTTP status at 200.

**What I verified independently.** I configured a monitor called LLM API to expect an array named `LLM`. I left the demo on **Healthy**, which returns `{"courses":[]}`. I checked both a scheduled result and a manual result. Then I opened Courses API, kept the rule that `courses` must be an array and selected **Wrong type** to return `{"courses":null}`.

**Outcome.** Both monitors received HTTP 200, but they failed for different reasons. LLM API expected a field the response did not contain (`MISSING_FIELD`). Courses API found the field, but its value was null (`WRONG_TYPE`). The first result showed me how a mistake in my monitor configuration could make a healthy response fail.

## 2. Check when repeated failures open an incident

**How Code0 helped.** Code0 helped me connect **Run now** and scheduled checks to the same [check runner](../server/src/monitoring/runCheck.ts), which counts consecutive failures. I used that count in the [incident rules](../server/src/incidents/lifecycle.ts) to open an incident on failure three and reuse it on later failures.

**What I verified independently.** I compared the [Courses API history](../client/src/pages/Detail.tsx) with the incident’s opening time. I counted one scheduled pass at 20:29:18 and four manual failures between 20:29:40 and 20:29:43. I checked the incident count after the fourth failure and calculated the pass rate from the five results.

**Outcome.** The third failure at 20:29:42 opened one high-severity incident in Investigating. After the fourth failure, the service was Down and I still saw just one open incident. The displayed 20% matched one pass in five checks.

## 3. Verify who closes a recovered incident

**How Code0 helped.** Code0 helped me separate automatic recovery from owner confirmation. The [recovery logic](../server/src/incidents/lifecycle.ts) records the passing check, and the [incident page](../client/src/pages/IncidentPage.tsx) lets me review the result, enter a reason and confirm resolution.

**What I verified independently.** I checked the service health and incident status after a passing check. I then entered a reason, selected **Confirm resolution** and compared the times and actors on the two timeline entries.

**Outcome.** At 20:30:43, the system moved the incident from Investigating to Monitoring. The service was Healthy, but the incident remained open. At 20:31:26, the timeline recorded my confirmation as an owner action and the incident became Resolved.

## What the automated tests checked

I also ran the [browser tests](testing.md#browser-and-database-comparison). The [monitoring script](../scripts/smoke.mjs) compared nine manual checks with MongoDB, and the [incident sequence](../scripts/monitor-smoke.mjs) compared the incident IDs returned on failures three and four. That ID comparison went beyond the single open incident I could see in the browser.

The [probe tests](../server/tests/probe.test.ts) cover missing fields and null values. The [monitoring tests](../server/tests/monitoring.test.ts) also cover a failure after recovery but before confirmation. In that case, the same incident returns to Investigating.
