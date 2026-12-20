# task-188 cloud test run: report
Branch: cloud-test/task-188-0602c339c6-20261220T005041Z
Head: 0602c339c6e239cf9b46e4548096ab8c523a2428 (test tree matched, per setup)
Usage gate: go (test-only). Setup: no MISSING / install / version / npm ci / test user / test tree failure lines.

Suite as cloudtest (non-root):
- format:check + check + test + build: rc=0 (suite.rc)
  - Prettier: all files pass
  - tsc --noEmit: clean (no output)
  - vitest: Test Files 310 passed (310); Tests 3328 passed (3328)
  - build: vite v8.4.1, built in 504ms
- check:e2e + test:e2e: rc=0 (suite-e2e.rc). Run with --trace off appended to test:e2e.
  - Playwright: 213 passed, 5 skipped (8.1m)
  - pinShot skipped under CI annotations (13 lines, verbatim in suite-e2e.out)

Notes:
- Agent proxy logged 403s for test-fixture hosts (cdn.test, *.example, cdn.tagfixture.test). Not acted on.
- Nothing failed, so no probes (step 2) were run.
