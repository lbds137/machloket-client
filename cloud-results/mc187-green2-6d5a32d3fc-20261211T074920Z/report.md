# mc187-green2 cloud test report

Branch: cloud-test/mc187-green2-6d5a32d3fc-20261211T074920Z
Head: 6d5a32d3fc971bd27f19f7d0eb3aa968748d40d5 (matches setup "test tree:")
Host: vm, 4 cpu, Ubuntu 24.04.5. Placement guard passed (not steamdeck, not /home/deck).
Usage gate: cloud-gate: go week=97% stop 98%, test-only (reading 11 min old). Digest verified.

Setup: MISSING line: "chromium: MISSING" (host tools list). Chromium was then installed via Chrome for Testing (chromium 1255, 159.0.8154.6); browser ok. No install FAILED, VERSION PROBLEM, npm ci FAILED, test user FAILED or test tree FAILED lines.
Suite user: cloudtest (not root).

Gate chain (format:check && check && test && build) as cloudtest: rc=0
- Vitest: Test Files 300 passed (300); Tests 3090 passed (3090)
- check: tsc --noEmit, no errors. Tail: "> machloket@0.2.0 check" / "> npx tsc -p tsconfig.json --noEmit"
- build: vite build, "built in 620ms", with INEFFECTIVE_DYNAMIC_IMPORT and SOURCEMAP_BROKEN warnings (not failures)

E2E (check:e2e && test:e2e) as cloudtest: rc=0
- Playwright: 200 passed, 5 skipped (8.7m)
- Skipped-screenshot annotations (pinShot skipped under CI): 13 lines, see suite-e2e.out

Failing parts: none. No probes run.
MISSING: none beyond the setup chromium line above. All step-3 files copied.
Nothing unfinished.
