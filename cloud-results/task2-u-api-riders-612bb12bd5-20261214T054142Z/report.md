# Cloud unit task2-u-api-riders-612bb12bd5 — report

Branch: cloud-test/task2-u-api-riders-612bb12bd5-20261214T054142Z
Base/head: 612bb12bd5576c019e3d9d785b5a2ef007a24efe (setup "test tree" matches)
Host: hostname vm, 4 cores, Ubuntu 24.04.5 (not the Deck; guard passed)

Usage gate: `cloud-gate: go week=34% stop 98%, test-only (reading 3 min old)`, digest verified, rc 0.

Setup: ran as root, `suite as cloudtest:` and `e2e as cloudtest:` lines printed (test user ok).
- MISSING: `chromium` not on PATH (setup line `chromium: MISSING`); Playwright uses its own Chrome for Testing build (1255), which installed fine.
- No `install FAILED`, `VERSION PROBLEM`, `npm ci FAILED`, `test user FAILED`, or `test tree FAILED` lines.

Gate chain (`npm run format:check && npm run check && npm test && npm run build`, as cloudtest): rc=1
- format:check: passed ("All matched files use Prettier code style!")
- check (tsc --noEmit): passed, no output.
- test: FAILED. `Test Files 1 failed | 305 passed (306)`, `Tests 1 failed | 3204 passed (3205)`.
  Failing: checkURLs.test.ts > "the Yes answer settles when the well-known's urls can't be rebuilt" — `dialog button "Yes" not found`.
  Reproduced alone as cloudtest (probe rc=1), same result. Output in probes/test.out.
- build: not reached in the chain (chain stops at first failure). Probed alone as cloudtest: rc=0, `✓ built in 606ms`.

E2E tier (`npm run check:e2e && npm run test:e2e`, as cloudtest): rc=0
- Playwright: `5 skipped`, `204 passed (8.3m)`.
- Screenshot pins skipped under CI (CI=1), e.g. `pinShot skipped under CI: blocked-bar.png` (10 lines in suite-e2e.out).

Tails of `npm run check` (last 5 lines of its output):
```
> machloket@0.2.0 check
> npx tsc -p tsconfig.json --noEmit
```
Tail of `npm run build` (last 5 lines, probe): `[plugin build-revision] [SOURCEMAP_BROKEN] ...`, `✓ built in 606ms`, `rc=0`.

Proxy: agent-proxy 403 lines for example/test hosts during the test run (expected test fixtures; not analysed).

Changes to the repo code: none. Only added: cloud-results/task2-u-api-riders-612bb12bd5-20261214T054142Z/.
Not done: nothing else. Failure is recorded, not analysed.
