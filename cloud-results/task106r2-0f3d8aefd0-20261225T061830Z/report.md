# task106r2-0f3d8aefd0-20261225T061830Z: test-only run

Branch: cloud-test/task106r2-0f3d8aefd0-20261225T061830Z
HEAD tested: 0f3d8aefd077d7a33283de7045cfb712ee2b003b (setup "test tree" line matches)
Result: GREEN (suite rc=0, e2e rc=0)

Placement: hostname vm, 4 CPUs, /home/user/machloket-client (not steamdeck / /home/deck).
Usage gate: "cloud-gate: go week=75% stop 98%, test-only (reading 20 min old)", sha256 pin verified.
Setup: no MISSING / install FAILED / VERSION PROBLEM / npm ci FAILED / test user FAILED / test tree FAILED lines.

Tiers (all run as user cloudtest):
- Gate chain (suite.out): format:check, check (tsc, no output), test, build. rc=0.
  - Vitest: Test Files 357 passed (357); Tests 4485 passed (4485).
  - Build: vite v8.4.3 "✓ built in 601ms".
- e2e tier (suite-e2e.out): check:e2e (tsc, no output) then test:e2e. rc=0.
  - Playwright: 414 passed (8.1m), 6 skipped (420 total, 1 worker).
  - Command run: `npm run check:e2e && npm run test:e2e -- --trace off` (the --trace off flag is added; setup's printed line had none).

Skipped-screenshot annotation lines (verbatim, e2e only; gate chain had none):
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

Notes:
- Step 2 (failing-part logs) skipped: no part failed.
- Proxy noise during the gate run: 20 connections to fixture hosts (*.test, *.example) returned HTTP 403 from the agent proxy. The tests passed; these hosts are test fixtures.
- Nothing in the repo was changed. Only cloud-results/task106r2-0f3d8aefd0-20261225T061830Z/ is committed.
