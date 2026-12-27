# task380-r4-30a7d31c96-20261227T083145Z report

Branch: cloud-test/task380-r4-30a7d31c96-20261227T083145Z
Head: 30a7d31c967803216e98cc09d19b21c62e8e3cb7 (matches setup's test tree line)
Usage gate: go (week=7% stop 98%, test-only)

Gates (run as cloudtest, the non-root user):
- suite (format:check && check && test && build): rc=0
  - format:check: passed; check (tsc --noEmit): passed, no output
  - vitest: Test Files 368 passed (368); Tests 4655 passed (4655)
  - build: vite build, built in 607ms
- e2e (check:e2e && test:e2e): rc=0
  - Playwright: 423 passed, 6 skipped (9.0m)
  - pinShot skipped under CI annotations: blocked-bar.png, embed-rich-thumb.png, forward-card.png, header-icons.png, context-menu.png, invite-page.png, modal-errors.png, notify-bar.png, sheet-open.png, single-sheet-open.png, slash-popup.png (and others in suite-e2e.out)
- Setup: no MISSING, install FAILED, VERSION PROBLEM, npm ci FAILED, test user FAILED or test tree FAILED lines.
- Proxy notice during suite: 20 connections to test-fixture hosts (cdn.test, origin.example, etc.) refused with 403 by agent proxy; suite still passed. Not analysed.
- No failing parts, so no probes were run.

Results: cloud-results/task380-r4-30a7d31c96-20261227T083145Z/ (cloud-setup.out, suite.out, suite.rc, suite-gate.rc, suite-e2e.out, suite-e2e.rc, suite-gate.rc, head.txt, host.txt)
