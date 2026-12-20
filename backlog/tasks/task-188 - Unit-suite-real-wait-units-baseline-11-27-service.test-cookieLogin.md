---
id: TASK-188
title: 'Unit-suite real-wait units (baseline 11-27): service.test, cookieLogin'
status: Done
assignee: []
created_date: '2026-11-27T08:28:00Z'
updated_date: '2026-12-20T01:12:00Z'
labels:
  - tooling
  - testing
  - deferred
dependencies: []
priority: medium
type: task
ordinal: 119920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
From the 11-27 baseline (docs/local/baseline-vitest.json, git-ignored): two unit files still pay real-timer waits the Unit D treatment (injectable budget, shorter holds, margins that outlast vi.waitFor polls) would shrink.

- service.test: 27.1s total, 17 tests at 2s or more (the largest real-wait block left in the vitest stage; stage total 145.6s under fleet load, peak 7 concurrent files proves config is not the cap).
- cookieLogin tests: ~10.5s over 16 tests (~0.65s average, holds scattered through the login flow).

Same rules as PR #238: never weaken or drop an assertion; inject the threshold; keep flake margins larger than any poll. Measure after with suite-time and record the numbers on the PR.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-19: Merged in PR #332 (`e3c7ac38`). Replaced fixed sleeps in `src/webpage/service.test.ts` with deterministic worker `awaitActivate` sync (`[activateCheck, inFlightCheck, cdnOpChain]` in `src/webpage/service.ts`), `until("updates:false")` replies, `expect.poll`, and injectable `pingTimeoutMs` on `portDiagnosis`. Exposed `InstancePicker.debounceMs = 500` in `src/webpage/settings.ts` (unchanged in production, `instancePicker.test.ts` still exercises 500 ms default) and set to 0 in `src/webpage/cookieLogin.test.ts`. Also folded PR #329 review low (`PRECACHE_CONCURRENCY` comment).

Measured before / after:
- Cloud full Vitest (`310 files / 3328 tests`, cloud-test VM): 92.93 s (`task-253`) -> 55.18 s (`task-188-0602c339c6-20261220T005041Z`, -40.6%).
- GitHub Actions `npm test`: 94 s (PR #331) -> 52 s (PR #332, -44.7%); total `gate`: 7m40s -> 6m22s.
- Local targeted `service.test.ts`: 94.82 s -> 17.07-18.75 s (~80-82% faster).
- Local targeted `cookieLogin.test.ts`: ~12.5 s -> 2.64 s (~79% faster).
<!-- SECTION:NOTES:END -->
