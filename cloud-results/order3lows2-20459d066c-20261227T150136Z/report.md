# Cloud unit order3lows2-20459d066c: report

Branch: cloud-test/order3lows2-20459d066c-20261227T150136Z
Results head (tree the suite ran on): 20459d066c0000bb8906b3d7a6ec1fd509d2f43a
Commit with results: 503739704e6136f24843830f4c3bd5cbbdef8c63
Verdict: RED. Gate chain rc=1 (unit test failure). e2e tier green.

Usage gate: go (week=26% stop 98%, test-only). Placement guard: vm, not the owner's machine.
Setup: no MISSING / install / VERSION / npm ci / test user / test tree FAILED lines. Ran as cloudtest.

Gate chain (suite.out, format:check && check && test && build), rc=1:
- format:check: passed (prettier --check . produced no errors)
- check: passed (tsc --noEmit, no output)
- test: FAILED. Vitest: Test Files 1 failed | 369 passed (370); Tests 1 failed | 4684 passed (4685).
  Failing: changeUsernameForm.test.ts > change-username form > wires mfaRetry on change-username and change-discriminator and adopts rotated token on change-email
  (AssertionError: expected "adoptRotatedToken" to be called with ['rotated-email-tok']). Solo probe reproduced it (probes/test.out, rc=1).
- build: NOT RUN (chain stopped at test because of &&).

e2e tier (suite-e2e.out, check:e2e && test:e2e), rc=0: 431 passed, 6 skipped.

Missing lines: none. Every step that was meant to run ran, except the gate's build.
Skipped-screenshot annotations (verbatim, from suite-e2e.out):
pinShot skipped under CI: blocked-bar.png
pinShot skipped under CI: embed-rich-thumb.png
pinShot skipped under CI: forward-card.png
pinShot skipped under CI: header-icons.png
pinShot skipped under CI: context-menu.png
pinShot skipped under CI: invite-page.png
pinShot skipped under CI: modal-errors.png
pinShot skipped under CI: notify-bar.png
pinShot skipped under CI: form-sheet-keyboard.png
pinShot skipped under CI: recovery-bar.png
pinShot skipped under CI: sheet-open.png
pinShot skipped under CI: single-sheet-open.png
pinShot skipped under CI: slash-popup.png

Not analysed, per instructions.
