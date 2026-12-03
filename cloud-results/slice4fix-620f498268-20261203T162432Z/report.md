# Cloud unit slice4fix-620f498268 report

Branch: cloud-test/slice4fix-620f498268-20261203T162432Z
Base/head of suite: 620f498268683d0ce173c07ba64bb46252afa1c3 (commit with results: 2a48d63300f7040dd6ef0d576c5f5857b77a84ef)

Usage gate: go (week=77% stop 98%, test-only). Digest verified.
Placement: hostname vm, 4 cpus, /home/user/machloket-client (not steamdeck/deck).

Setup: npm ci ok; chromium-for-testing installed for cloudtest; host tool list reports `chromium: MISSING` (system binary absent, test-user Playwright browser present). No install FAILED, VERSION PROBLEM, npm ci FAILED, test user FAILED, or test tree FAILED lines. test tree: 620f498268683d0ce173c07ba64bb46252afa1c3 (matches head).

Suite as cloudtest (rc=0): format:check (clean), check (tsc, no output, rc 0), test: Test Files 289 passed (289), Tests 2730 passed (2730); build built in 786ms.
e2e as cloudtest (rc=0): check:e2e ok; test:e2e: 197 passed, 5 skipped (7.3m).
Note: e2e run used `npm run test:e2e -- --trace off`.
Skipped-screenshot annotations: 13 `pinShot skipped under CI:` lines (CI=1), see cloud-results/slice4fix-620f498268-20261203T162432Z/suite-e2e.out.

Failing parts: none; no probes run.
Nothing unfinished.
