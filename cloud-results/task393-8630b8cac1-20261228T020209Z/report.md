# task393-8630b8cac1 — test run report

Branch: cloud-test/task393-8630b8cac1-20261228T020209Z
HEAD tested: 8630b8cac1ace7919d9da154c3843afa0ec5660e (matches setup "test tree:" line)

## Gates
- Usage gate: cloud-gate: go week=85% stop 98%, test-only (pinned digest verified, rc=0)
- Setup: no MISSING / install FAILED / VERSION PROBLEM / npm ci FAILED / test user FAILED / test tree FAILED lines
- Gate chain (suite.rc): rc=0, run as cloudtest
  - format:check: pass
  - check (tsc --noEmit): pass, no output
  - test (vitest): Test Files 382 passed (382); Tests 4912 passed (4912)
  - build: pass, "✓ built in 656ms"
- e2e tier (suite-e2e.rc): rc=0, run as cloudtest
  - check:e2e: pass
  - test:e2e (Playwright, chromium-phone): 439 passed, 6 skipped (9.8m)
- Failing parts: none, so no probe reruns.

## Annotations (verbatim)
- pinShot skipped under CI: blocked-bar.png
- pinShot skipped under CI: embed-rich-thumb.png
- pinShot skipped under CI: forward-card.png
- pinShot skipped under CI: header-icons.png
- pinShot skipped under CI: context-menu.png
- pinShot skipped under CI: invite-page.png
- pinShot skipped under CI: modal-errors.png
- pinShot skipped under CI: notify-bar.png

## Notes
- During the gate chain, the agent proxy logged refused connections to test-fixture hosts (cdn.test, cdn.tagfixture.test, i.example, media.example, tracker.example, and 4 more), HTTP 403. The suite still passed. Not worked around.
- Host: 4 vCPU, Ubuntu 24.04.5 (results in host.txt).

## Unfinished
- None.
