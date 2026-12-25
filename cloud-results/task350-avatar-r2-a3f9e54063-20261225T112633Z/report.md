# task350-avatar-r2-a3f9e54063 — suite run report

Branch: cloud-test/task350-avatar-r2-a3f9e54063-20261225T112633Z
Head (tree the suite ran on): a3f9e5406351823544ffd8ee73497652cb43f9b5
Host: vm, 4 cores, Ubuntu 24.04.5. Placement guard passed (not steamdeck, not /home/deck).
Usage gate: digest verified, `cloud-gate: go week=76% stop 98%, test-only (reading 18 min old)`.
Setup: no MISSING / install FAILED / VERSION PROBLEM / npm ci FAILED / test user FAILED / test tree FAILED lines. Test tree matched the base commit. Suite ran as cloudtest.

Step 1 — gate chain (format:check && check && test && build): rc=0
- format:check: prettier --check passed
- check: tsc --noEmit passed, no output
- test: Test Files 359 passed (359); Tests 4530 passed (4530)
- build: vite build, built in 557ms, rc=0

Step 1b — e2e tier (check:e2e && test:e2e --trace off): rc=1
- check:e2e: passed (the chain reached test:e2e)
- test:e2e first run: 1 failed, 414 passed, 6 skipped (8.2m).
  Failing test: [chromium-phone] e2e/rail-keys.spec.ts:109 "Tab goes through the server list, and Enter and Space open what it is on"
- Step 2 re-run of test:e2e alone (same user, same env): 415 passed, 6 skipped (8.3m), rc=0.
  So the first run's failure did not reproduce. Not analysed further, per the task.

Skipped-screenshot annotations (CI=1, verbatim, pinShot skipped under CI):
blocked-bar.png, context-menu.png, embed-rich-thumb.png, form-sheet-keyboard.png, forward-card.png, header-icons.png, invite-page.png, modal-errors.png, notify-bar.png, recovery-bar.png, sheet-open.png, single-sheet-open.png, slash-popup.png

Recorder: suite.rc=rc=1 (folded e2e result), suite-gate.rc=rc=0, suite-e2e.rc=rc=1.

Notes:
- The e2e command ran with `--trace off` appended (per the harness rules); the setup line did not include it.
- Agent-proxy 403 lines appeared during the gate run (test fixture hosts such as cdn.test, example); they are test-fixture hosts, not failures.
- No repo code changed. Files added only under cloud-results/task350-avatar-r2-a3f9e54063-20261225T112633Z/.

Unfinished: nothing.
