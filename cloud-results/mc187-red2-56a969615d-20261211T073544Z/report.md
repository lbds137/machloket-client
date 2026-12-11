# mc187-red2 cloud test report (56a969615d)

Branch: cloud-test/mc187-red2-56a969615d-20261211T073544Z
Head: 56a969615d06e90b3ea429a12249ec091ab8516e (test tree matches setup line)
Placement: hostname vm, cwd /home/user/machloket-client (not owner machine)
Usage gate: go (week=97% stop 98%, test-only)

Suite as cloudtest (gate chain):
- format:check: passed
- check (tsc): passed, no output
- test: FAILED rc=1 (Test Files 1 failed | 298 passed; Tests 3 failed | 3086 passed; Errors 1 error, "Cannot connect to the server in 60 seconds", inviteSameApiSwitcher.test.ts)
- build: NOT RUN (chain stopped at test)
- Probe (npm run test alone): rc=1, Test Files 1 failed | 299 passed; Tests 3 failed | 3087 passed. Failing: utils/membersView.test.ts (3 tests). No Errors line.

E2E as cloudtest:
- check:e2e: passed
- test:e2e: rc=0, 200 passed, 5 skipped (7.9m)
- pinShot skipped-under-CI annotations: 13 lines (blocked-bar, context-menu, embed-rich-thumb, form-sheet-keyboard, forward-card, header-icons, invite-page, modal-errors, notify-bar, recovery-bar, sheet-open, single-sheet-open, slash-popup)

Setup: MISSING: chromium on PATH (Playwright chromium installed OK). No install FAILED / VERSION PROBLEM / npm ci FAILED / test user FAILED / test tree FAILED lines.
Proxy: 403 refusals for test-fixture hosts (cdn.test, i.example, etc.) during the test run.

Suite is NOT green: test part failed; build not run. No code changed.
