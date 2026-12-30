# task407-r4 cloud test run report

Branch: cloud-test/task407-r4-5bda3cb7f1-20261230T131230Z
Head (suite ran on): 5bda3cb7f1bfb84e453a168af4d1aa23d56ee471
Usage gate: go (test-only, digest verified)

Setup: no MISSING / install FAILED / VERSION PROBLEM / npm ci FAILED / test user FAILED / test tree FAILED lines. test tree matches head.

Gate chain (suite as cloudtest): rc=0
- format:check: pass
- check (tsc --noEmit): pass, no output
- test (vitest): Test Files 388 passed (388); Tests 5228 passed (5228)
- build (vite): built in 603ms, 213 modules transformed

E2E tier (check:e2e && test:e2e as cloudtest): rc=0
- Playwright: 446 passed (9.3m), 11 skipped
- 13 pinShot screenshot-skip annotations under CI (verbatim format: "pinShot skipped under CI: <name>.png")

Missing steps: none. Failing parts: none (step 2 probes not needed).

Code changed: none. Files added only under cloud-results/task407-r4-5bda3cb7f1-20261230T131230Z/.
