# order3lows3 cloud test run

Branch: cloud-test/order3lows3-404cd30cf8-20261227T152032Z
Head (results commit): 667e77fa
Tree suite ran on: 404cd30cf860e057ed297e04a4b0902b5d152232 (test tree matched)

Usage gate: go (test-only), digest verified.
Setup: no MISSING / install FAILED / VERSION PROBLEM / npm ci FAILED / test user FAILED / test tree FAILED lines. Node reported as v22.24.0 (CLAUDE.md names Node 24; not flagged by setup).

Gate chain (suite as cloudtest), rc=0:
  format:check: ok
  check (tsc --noEmit): no output, clean
  test: Test Files  370 passed (370); Tests  4685 passed (4685)
  build: built in 644ms

E2E tier (check:e2e && test:e2e as cloudtest), rc=0:
  Playwright: 431 passed (10.7m), 6 skipped, no failed line
  Note: ✘ markers appear for 6 specs (contract, csp, harness) whose titles say they fail on purpose; the summary reports 0 failed and rc=0.

Skipped-screenshot annotations (verbatim):
pinShot skipped under CI: blocked-bar.png
pinShot skipped under CI: context-menu.png
pinShot skipped under CI: embed-rich-thumb.png
pinShot skipped under CI: form-sheet-keyboard.png
pinShot skipped under CI: forward-card.png
pinShot skipped under CI: header-icons.png
pinShot skipped under CI: invite-page.png
pinShot skipped under CI: modal-errors.png
pinShot skipped under CI: notify-bar.png
pinShot skipped under CI: recovery-bar.png
pinShot skipped under CI: sheet-open.png
pinShot skipped under CI: single-sheet-open.png
pinShot skipped under CI: slash-popup.png

Failing parts: none; step 2 probes not needed.
