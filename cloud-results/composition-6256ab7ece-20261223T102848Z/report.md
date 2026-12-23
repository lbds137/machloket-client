# Cloud unit composition-6256ab7ece-20261223T102848Z (test-only)

Host: vm (4 CPU, Ubuntu 24.04). Base 6256ab7ece72495fe9d726de1ee92253a968144e, branch cloud-test/composition-6256ab7ece-20261223T102848Z.
Usage gate: pinned digest matched; `cloud-gate: go week=23% stop 98%, test-only`.
Setup: no MISSING / install FAILED / VERSION PROBLEM / npm ci FAILED / test user FAILED / test tree FAILED lines. Test tree matched base commit.

Gate chain (suite as cloudtest), suite.rc = rc=0:
- format:check: pass
- check (tsc --noEmit): pass, silent
- test (vitest): Test Files 340 passed (340); Tests 4078 passed (4078)
- build: built in 646ms, rc=0

E2E tier (suite as cloudtest), suite-e2e.rc = rc=1:
- check:e2e: pass
- test:e2e: 1 failed, 6 skipped, 262 passed (6.0m)
  - failing: e2e/composition-keys.spec.ts:77 "an Enter the browser repeats for the page after the composition sends" [chromium-phone] (expected ["日本"], received [])
- Probe rerun of test:e2e alone (probes/test:e2e.out): 263 passed, 6 skipped, rc=0. Same test passed on rerun, so the first failure looks flaky. Not analysed further.

Recorder: suite.rc overwritten to rc=1 because suite-e2e.rc is not rc=0 (suite-gate.rc keeps the gate rc=0).

Skipped-screenshot annotations (Deck-local pins skipped under CI=1), verbatim, 13 lines:
pinShot skipped under CI: blocked-bar.png / context-menu.png / embed-rich-thumb.png / form-sheet-keyboard.png / forward-card.png / header-icons.png / invite-page.png / modal-errors.png / notify-bar.png / recovery-bar.png / sheet-open.png / single-sheet-open.png / slash-popup.png

Proxy noise: during the gate run the agent proxy logged 403s for fixture hosts (cdn.test, i.example, home.example, etc.). These are test-fixture hosts, not a suite failure.

Unfinished: nothing. No repo code changed; only cloud-results/composition-6256ab7ece-20261223T102848Z/ was added.
