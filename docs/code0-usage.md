# How Code0 was used to build Pulse

[Project overview](../README.md) · [Reproduce an incident](../README.md#reproduce-an-incident) · [Verification record](testing.md)

Ansh Srivastava reports giving Code0 the Pulse implementation plan in one request, using Codex through Code0 to build the application, and checking the result in a browser on 20 December 2026. The three scenarios below describe that walkthrough. The original prompt and reply are unavailable, so the exact exchange and attribution of individual edits cannot be independently verified from the repository.

The earlier project record describes a saved foundation plan that called for comparing browser results with MongoDB across a refresh and a server restart. The [browser test](../scripts/smoke.mjs) implements that comparison. Its assertions and the source links below let a reader verify the behavior independently.

## 1. Catch errors in an HTTP 200 response

**Developer observation.** A monitor named LLM API expected an array called `LLM` from `demo-courses`. The healthy demo returned `{"courses":[]}`. Both a scheduled check and a manual check failed because the expected field was missing. On Courses API, choosing **Wrong type** returned `{"courses":null}`. Both examples returned HTTP 200.

**How to verify.** The [demo server](../server/src/demo/fixture.ts) changes the response for each service. The [probe](../server/src/monitoring/probe.ts) checks the HTTP status first. With a JSON rule enabled, an absent field gives `MISSING_FIELD` and an explicit null where an array is expected gives `WRONG_TYPE`. The [probe tests](../server/tests/probe.test.ts) cover both outcomes.

## 2. Turn repeated failures into one incident

**Developer observation.** The [service history](../client/src/pages/Detail.tsx) showed a scheduled pass followed by four manual failures. The third failure opened a high-severity incident. After the fourth failure, Courses API was Down with one open incident and one pass in five checks (20%).

**How to verify.** The [runner](../server/src/monitoring/runCheck.ts) updates the failure streak and applies the [incident rules](../server/src/incidents/lifecycle.ts) in one transaction. The [browser sequence](../scripts/monitor-smoke.mjs) compares the incident IDs returned on failures three and four. The [monitoring tests](../server/tests/monitoring.test.ts) also try to insert a second active automatic incident and check that MongoDB rejects it.

## 3. Separate recovery from closure

**Developer observation.** A passing check moved the incident from Investigating to Monitoring at 20:30:43. At 20:31:26, the timeline recorded the owner’s confirmation. The service was Healthy and the incident was Resolved.

**How to verify.** The [incident page](../client/src/pages/IncidentPage.tsx) distinguishes system events from owner actions. To confirm resolution, the owner must give a reason while monitoring is enabled and the latest check is still healthy and fresh. A failure before confirmation returns the same incident to Investigating. Cases A07 and A08 in the [acceptance matrix](testing.md#acceptance-matrix) cover that sequence.

See the [developer walkthrough](testing.md#developer-walkthrough) for the reported times and the [direct API replay](testing.md#direct-api-replay) for a separate account of persistence and incident identity.
