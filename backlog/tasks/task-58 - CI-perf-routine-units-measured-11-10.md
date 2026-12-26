---
id: TASK-58
title: CI/perf routine units (measured 11-10)
status: Done
assignee: []
created_date: '2026-11-19T22:20:00Z'
updated_date: '2026-12-26T20:55:51Z'
labels:
  - tooling
  - e2e
  - deferred
dependencies: []
priority: medium
ordinal: 810
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Config-only units; prove each with a CI timing on its PR (no red-first for config):
- Unit A: CI e2e workers process.env.CI ? 2 : 1 (playwright.config.ts:25; est. 417s -> ~210s) + cache the Playwright browsers dir in CI (~13s/job) + concurrency cancel-in-progress (check first that automerge does not need the cancelled run's status) + build-twice tidy (<=2s).
- Unit D: make the pingGuard test budget overridable (utils.ts pingTimeoutMs + pingGuard.test.ts; file 30s -> ~1.5s).
- F5: vitest maxWorkers 3 locally (peak RSS 2.3GB -> ~1.2GB inferred; measure before/after).
- Unit B (measure A first; may not pay for itself): split CI into a unit job + 2 e2e shards.
- Unit C (medium risk): login once + storageState + deep links instead of UI login per test; keep app-boot/login-layer/smoke/harness/full-storage-boot on UI login.

Known and accepted: the backlog.md devDependency adds one platform binary to every npm ci (CI included, CLI never run there) — exact pin kept for store-layout integrity; revisit here if install time ever registers.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Unit A landed 11-29 in PR #242 (be3d3879): GitHub Actions e2e workers 2 (keyed on GITHUB_ACTIONS, so the cloud VM and local CI=1 runs stay at 1), Playwright browser cache, PR-only cancel concurrency, separate build step dropped; codeql.yml timeout/concurrency/backlog paths-ignore folded in (#227 low). Measured on the PR run (gh run view 46236371050): test:e2e 438s to 259s (-41%), no stall at retries 0; gate job about 9m to 6m02s. Cache: cold run only; main rarely seeds it (review low, carried-lows.md #242). Remaining: F5, Unit B (measure first), Unit C.

Unit C landed 12-19 in PR #333 (418a5e33): worker-cached Playwright storageState via authedTest + openMockChannel deep links in e2e/fixtures.ts, migrating 51 eligible e2e specs while keeping all 9 unauthenticated/boot/login/full-storage specs (plus oauth2-authorize test 1 and channel-reopen test 1 two-tap path) on UI login; folded 3 TASK-250 e2e-mock lows. Measured: cloud 1-worker e2e 8.1m (task-188) to 4.9m (-39.5%, 213 passed / 5 skipped, 0 retries, run task-58-c-9f8f5353c9-20261220T012852Z); GitHub Actions 2-worker test:e2e 4m29s (PR #332) to 3m31s (-21.6%, gh run view 50566028983) and total gate 6m22s to 5m23s. Remaining: Unit B (CI split — note Ruleset 26368526 requires status check context "gate", so any split must keep a thin gate rollup job; weigh against current 5m23s gate) and F5 (local vitest maxWorkers).

Unit B landed 12-20 in PR #335 (9c1c9687): split .github/workflows/ci.yml into parallel unit (with Playwright browser cache + Chromium for browser-mode Vitest) + 2 e2e shards (fail-fast: false, 108/110 tests split) behind required gate rollup (if: always(), strict success check on unit+e2e for Ruleset 26368526); added workflow_dispatch, push-only paths-ignore [backlog/**], ci.yml in .github/post-merge-workflows (TASK-251), and folded PR #333 lows L122-L125. Red-gate proof on draft PR #334 (gh run view 50589961734): e2e (2) failed, unit + e2e (1) finished green, gate ran and failed. Measured on PR #335 (gh run view 50590856738): unit 1m39s, e2e (1) 2m12s, e2e (2) 2m21s, gate 4s; total CI wall time 5m23s (PR #333) to 2m53s (-46.4%; -62.4% from 7m40s pre-TASK-188). Post-merge workflow_dispatch confirmed on main (gh run view 50591159256). Remaining: F5 (local vitest maxWorkers — unmeasured under cloud-only full-suite rule).

Status check 12-21: back to To Do. Units A, B, C and D are merged; only F5 is left (no maxWorkers setting in vite.config.js on main). Blocker, still in force: measuring F5 needs full local vitest runs before and after, and full suites currently run in the cloud only.

2026-12-26 cleanup: Units A-D merged (PR #242, PR #335, PR #333, PR #238). Moved remaining item F5 (local Vitest maxWorkers measurement, verified open on main) to Deferred card TASK-361.
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: machloket-client
created: 2026-11-27T08:28:00Z

---

Unit D landed 11-27 in PR #238 (merged 26fc5715, three main commits): injectable ping budget param (pingResponse/pingOK/checkURLs, default still pingTimeoutMs 10s so prod paths unchanged), hang pins 10s to 0.1s budget with races at BUDGET+2000, HANG_IT timeout 30s to 5s. Measured: pingGuard file 30.2s to 0.53s summed (5 tests); rateLimit two Retry-After header tests "1" to "0.5" (~1s to ~0.55s each, 300ms settle kept strictly inside the 500ms window; the retry_after 0.3 cancellation family deliberately untouched). Review: agy gemini PASS zero deviations; claude-review PASS 8530fb62 with three lows carried (carried-lows.md #238). Baseline floors 11-27 (suite-time log): format 29.8 / check 2.1 / vitest 145.6 / build 4.9 / check:e2e 5.4 / e2e 705.0s serial (workers=1 swap-stall ruling playwright.config.ts:22-25; summed 691 of 705 = serial floor). The e2e floor is Unit C work; A/B/F5 remain as filed.

---
<!-- COMMENTS:END -->
