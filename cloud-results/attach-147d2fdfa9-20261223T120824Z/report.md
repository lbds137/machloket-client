# attach-147d2fdfa9 test-only run

Branch: cloud-test/attach-147d2fdfa9-20261223T120824Z
Head: 147d2fdfa9c052122be77cbe72656785090c28e1
Usage gate: go (week=26% stop 98%, test-only)

Setup: no MISSING / install FAILED / VERSION PROBLEM / npm ci FAILED / test user FAILED / test tree FAILED lines.
Suite user: cloudtest (suite as cloudtest:). Test tree matched the base commit.

Gate chain (format:check && check && test && build): rc=0
- check: tsc --noEmit, clean
- test: Test Files 340 passed (340); Tests 4093 passed (4093)
- build: built in 439ms

E2E tier (check:e2e && test:e2e): rc=0
- Playwright: 269 passed (5.4m), 6 skipped

Skipped-screenshot annotations (13 in suite-e2e.out), verbatim form:
  pinShot skipped under CI: <name>.png
Rolled-up: suite-gate.rc rc=0, suite-e2e.rc rc=0, suite.rc rc=0.

Proxy notes: agent-proxy reported 403s for fixture hosts (cdn.test, i.example, bot.example, etc.) during the gate run. These are test fixtures, not failures; the gate exited 0.

Nothing unfinished. No repo code changed.
