# task363-b39a3bc4f9 test run report

Branch: cloud-test/task363-b39a3bc4f9-20261226T232640Z
Head (suite ran on): b39a3bc4f9096731b248c41edce13c4f6f169819
Commit pushed: 47404f42f480fcd70ac19c35e096fb064ad2f830 ("cloud-test: suite output")

Usage gate: go (test-only), digest verified.
Placement: host `vm`, cwd /home/user/machloket-client; not the owner's machine.
Setup: no MISSING / install FAILED / VERSION PROBLEM / npm ci FAILED / test user FAILED / test tree FAILED lines. test tree matched b39a3bc4f9.

Gate chain (suite.out), user cloudtest: rc=0
- format:check, check (tsc, clean), test, build all passed.
- Vitest: Test Files  359 passed (359); Tests  4594 passed (4594)
- build: built in 913ms (with existing INEFFECTIVE_DYNAMIC_IMPORT / SOURCEMAP_BROKEN warnings)

E2E tier (suite-e2e.out), user cloudtest: rc=0
- check:e2e clean; test:e2e: 422 passed, 6 skipped (12.9m)
- Took >600s foreground, ran in background; polled rc file.

Skipped-screenshot annotations (13, verbatim `pinShot skipped under CI: ...`):
blocked-bar.png, embed-rich-thumb.png, forward-card.png, header-icons.png, context-menu.png, invite-page.png, modal-errors.png, notify-bar.png, form-sheet-keyboard.png, recovery-bar.png, sheet-open.png, single-sheet-open.png, slash-popup.png

Proxy notices during the gate: agent-proxy 403 lines for fixture hosts (cdn.test, i.example, origin.example, media.example, etc.). Test fixtures, not worked around.

MISSING lines: none. Probe step: not needed (no failing parts).
Observation (not analysed): VM has node v22.24.0; CLAUDE.md specifies Node 24. Setup did not flag it.
