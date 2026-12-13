# task236-f134a00644 — suite report

Branch: cloud-test/task236-f134a00644-20261213T234501Z, base f134a00644771bb22984b73f700ac63618fd9059. No repo code changed; results only under cloud-results/task236-f134a00644-20261213T234501Z/.

Placement: host `vm`, 4 CPUs, /home/user/machloket-client (not the Deck). Usage gate: `cloud-gate: go week=23% stop 98%, test-only (reading 17 min old)`, rc=0.

Setup: rc=0. Test tree matches base. `chromium: MISSING` is the host probe; the cloudtest user has Chromium 159 installed. Suite ran as user `cloudtest` (no `test user FAILED`). No MISSING/install/VERSION/npm ci/test tree failures.

## Gate chain (`format:check && check && test && build`, as cloudtest) — rc=1
- format:check: passed (no output).
- check (tsc): passed, no output; tail empty.
- test: FAILED in this run. Vitest: `Test Files 299 passed (300)`, `Tests 3130 passed (3130)`, `Errors 1 error`. Cause: `src/webpage/clientLabel.test.ts` — `Cannot connect to the server in 60 seconds` (Vitest browser orchestrator).
- build: not run in the chain (stopped at test).

Re-run of test alone (same user, probes/test.out): rc=0, `Test Files 300 passed (300)`, `Tests 3133 passed (3133)`. The first failure did not reproduce; the suite is green on rerun but not on the first run.

Build alone (probes/build.out): rc=0, `✓ built in 556ms`. Tail of build output:
- [INEFFECTIVE_DYNAMIC_IMPORT] src/webpage/localuser.ts ... (warning)
- [SOURCEMAP_BROKEN] build-revision plugin (warning)
- ✓ built in 556ms

## e2e (`check:e2e && test:e2e`, as cloudtest) — rc=0
- check:e2e: passed (no output).
- test:e2e: `5 skipped`, `200 passed (8.2m)`.
- Skipped-screenshot annotations (13 unique, verbatim):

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

## Notes
- Agent-proxy 403 lines appeared in both runs from test fixtures hitting example hosts. Not analysed, per the task.
- Overall: the first gate-chain run was red (test flake); the rerun and build are green; e2e is green.
