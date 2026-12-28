# task395 cloud test run: b0f7fb625d54d23f330b484d0b6c35fd43f2c7fd

Branch: cloud-test/task395-b0f7fb625d-20261228T070152Z (no code changed; results only)

- Placement guard: hostname `vm`, pwd /home/user/machloket-client: OK.
- Usage gate: cloud-gate: go week=43% stop 98%, test-only. Digest verified.
- Setup: no MISSING / install FAILED / VERSION PROBLEM / npm ci FAILED / test user FAILED / test tree FAILED lines. `test tree: b0f7fb625d...` matches head.
- Suite gate chain (format:check && check && test && build), user cloudtest: rc=0.
  - Vitest: Test Files 384 passed (384); Tests 4946 passed (4946).
  - check (tsc --noEmit): clean, no output.
  - build: built in 636ms (INEFFECTIVE_DYNAMIC_IMPORT and SOURCEMAP_BROKEN warnings, not failures).
- e2e tier (check:e2e && test:e2e), user cloudtest: rc=0. Playwright: 444 passed, 6 skipped (8.2m).
  - Run as `npm run test:e2e -- --trace off`, not the bare setup line.
  - 13 `pinShot skipped under CI` annotations (screenshot pins; DOM asserts ran).
- Node: setup reports node v22.24.0; CLAUDE.md specifies Node 24. Setup did not flag it as a VERSION PROBLEM. Noted, not analysed.
- Proxy: some off-origin fixture hosts (cdn.test, i.example, media.example, thumbs.tenor.com, etc.) returned 403 from the agent proxy during the gate and e2e runs; the suite still passed.
- Step 2 probes: not needed (all parts rc=0).
