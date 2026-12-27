# lilafix-6781831dba-20261227T112728Z report

Branch: cloud-test/lilafix-6781831dba-20261227T112728Z
Head: 6781831dbac89c45a98afedd14a184945eca3670 (matches setup "test tree:" line)
Launch class: test-only. Usage gate: go (week=14% stop 98%), digest verified.
Host: vm, 4 CPUs, Ubuntu 24.04.5.

Setup: no MISSING, install FAILED, VERSION PROBLEM, npm ci FAILED, test user FAILED or test tree FAILED lines.
Note: setup ran node v22.24.0; CLAUDE.md names Node 24. Setup did not flag it, so no VERSION PROBLEM line exists.

Gate chain (suite as cloudtest): rc=0
- npm test: Test Files 370 passed (370); Tests 4677 passed (4677)
- npm run check (tsc): no output, clean
- npm run build: built successfully
- Proxy noted 403s for test-fixture hosts (cdn.test, *.example, etc.) during the run; the suite still passed.

E2E tier (suite-e2e as cloudtest): rc=0
- Playwright: 430 passed, 6 skipped (9.4m)
- 13 "pinShot skipped under CI" annotations (expected: CI=1 keeps Deck-local screenshot pins skipped).

Recorder: suite.rc=rc=0, suite-gate.rc=rc=0, suite-e2e.rc=rc=0.
Failing parts: none, so no probes were run.
Nothing unfinished.
