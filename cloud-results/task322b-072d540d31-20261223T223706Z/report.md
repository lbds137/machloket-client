# task322b suite run: 072d540d3151715668229079f0916d0ebf911b60

Host: vm (Ubuntu 24.04.5, 4 CPUs). Usage gate: go (test-only). Setup: no MISSING / install FAILED / VERSION PROBLEM / npm ci FAILED / test user FAILED / test tree FAILED lines; test tree matched 072d540d.

Gate chain (`format:check && check && test && build`), run as cloudtest: rc=0
- format:check: passed
- check (tsc --noEmit): passed, no output
- test: Test Files 343 passed (343); Tests 4145 passed (4145)
- build: built in 629ms; only rolldown warnings (INEFFECTIVE_DYNAMIC_IMPORT, SOURCEMAP_BROKEN in build-revision plugin)

E2E tier (`check:e2e && test:e2e`), run as cloudtest: rc=0
- check:e2e: passed
- test:e2e: 356 passed, 6 skipped (8.3m)

Skipped screenshot annotations: 13 "pinShot skipped under CI" lines in suite-e2e.out (CI=1 set by env file; DOM asserts still ran).

Proxy: 20 connections refused with HTTP 403 during the gate chain (cdn.test, cdn.tagfixture.test, i.example, outbox-reconnect.test, home.example, and others). These are fixture hostnames used by the suite; they did not fail any tier.

Missing steps: none. Probes: not needed (no failing parts).
Nothing unfinished. No repo code changed.
