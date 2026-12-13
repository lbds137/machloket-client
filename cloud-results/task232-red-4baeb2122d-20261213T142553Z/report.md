# task232-red-4baeb2122d-20261213T142553Z: suite run, RED (not green)

Branch: cloud-test/task232-red-4baeb2122d-20261213T142553Z, base 4baeb2122de179f3345c79fc690a90144953cf0a. No repo code changed; results only under cloud-results/task232-red-4baeb2122d-20261213T142553Z/.

Placement: host `vm`, 4 cpus, /home/user/machloket-client. Not the owner's machine.
Usage gate: `cloud-gate: go week=14% stop 98%, test-only`, digest verified.
Setup: test tree matches head. Suite ran as user `cloudtest`. Setup printed `chromium: MISSING` (system chromium); Chrome for Testing 159.0.8154.6 installed and used.

## Gate chain (suite.rc: rc=1)
- format:check rc=1: `src/webpage/favorites.test.ts` fails prettier. Chain stopped; check/test/build did not run in it.
- Probes (run alone; see probes/):
  - format:check rc=1 (same file).
  - check rc=1: `src/webpage/favorites.test.ts(546,43) TS2345` argument not assignable to `{ [key: string]: freq }`; `frecency: number` vs `-1`.
  - test rc=1: Vitest `Test Files  1 failed | 299 passed (300)`, `Tests  1 failed | 3096 passed (3097)`. Failing: favorites.test.ts > "favorites merge with a malformed server recentUses entry (TASK-232)" > "one unparseable recent-use id doesn't throw and is dropped, keeping the valid ids": `SyntaxError: Cannot convert bad to a ...`.
  - build rc=0: `✓ built in 596ms`.

## e2e tier (suite-e2e.rc: rc=1)
- check:e2e rc=1: same TS2345 error at favorites.test.ts:546. test:e2e never ran in the chain.
- Note: suite-e2e ran `npm run test:e2e -- --trace off` (the printed command had no `--trace off`; the harness rule asks for it).
- Probe test:e2e rc=0: `200 passed (8.6m)`, `5 skipped`.

## Skipped-screenshot annotations (verbatim, 13 lines)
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

## Other notes
- Missing items: none (no MISSING line for steps 3 files; setup's `chromium: MISSING` is the system browser only).
- Proxy noise: test run logged 403 connect_rejected lines for hosts such as cdn.test and i.example (agent-proxy). Recorded in probes/test.out, not analysed.
- Commit omits the Co-Authored-By model line: the environment rule forbids model identifiers in commits.
