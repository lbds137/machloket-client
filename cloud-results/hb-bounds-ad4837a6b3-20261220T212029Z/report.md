# hb-bounds-ad4837a6b3-20261220T212029Z report

Usage gate: go (week=26% stop 98%, test-only). Digest check passed.
Placement: vm, 4 cpus, not the Deck. Base ad4837a6b320b26eac9ae6ec58b0223f43d5d511 (test tree matches).
Setup: no MISSING / install FAILED / VERSION PROBLEM / npm ci FAILED / test user FAILED / test tree FAILED lines.

Gate chain (suite as cloudtest): format:check, check, test, build -> rc=0
  vitest: Test Files 311 passed (311); Tests 3416 passed (3416)
e2e tier (suite-e2e as cloudtest): check:e2e && test:e2e -> rc=0
  Playwright: 215 passed (4.6m), 5 skipped
Skipped-screenshot annotations: 13 "pinShot skipped under CI" lines (CI=1), see suite-e2e.out.

No failing parts; no probes run. Nothing changed in repo code.
Proxy 403 lines during the test run are from fixture hosts (cdn.test, *.example); expected.
