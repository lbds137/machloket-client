# client-lows-f033096ba6-20261227T204305Z: suite run report

Branch: cloud-test/client-lows-f033096ba6-20261227T204305Z
Base / head: f033096ba6db723e6862c7aec732b8b006473306 (tree verified by setup: `test tree:` matches)

## Guards
- Placement: hostname `vm`, 4 CPUs, /home/user/machloket-client. Not the owner's machine.
- Usage gate: pinned digest matched; `cloud-gate: go week=65% stop 98%, test-only`. Admitted.
- Setup: no MISSING, install FAILED, VERSION PROBLEM, npm ci FAILED, test user FAILED or test tree FAILED lines.
  Node reported as v22.24.0 (CLAUDE.md asks for Node 24). Setup did not flag it, so it is recorded here only.

## Gate runs
- Gate chain (`format:check && check && test && build`), as `cloudtest`: rc=0.
  - format:check: "All matched files use Prettier code style!"
  - check (`tsc --noEmit`): no output, clean.
  - test (vitest): Test Files 377 passed (377); Tests 4850 passed (4850).
  - build: `✓ built in 847ms`. Build warnings present: INEFFECTIVE_DYNAMIC_IMPORT on src/webpage/i18n.ts and SOURCEMAP_BROKEN from plugin build-revision. Neither fails the build.
- E2E tier (`check:e2e && test:e2e -- --trace off`), as `cloudtest`: rc=0.
  - Playwright: 436 passed, 6 skipped (8.9m).
  - The `--trace off` flag was added per the harness guidance; the printed command did not include it.

## Skipped-screenshot annotations (13 lines, verbatim form)
`pinShot skipped under CI: <name>.png` for blocked-bar, embed-rich-thumb, forward-card, header-icons, context-menu, invite-page, modal-errors, notify-bar, form-sheet-keyboard, recovery-bar, and others (13 total, all in suite-e2e.out).

## Network noise (not a failure)
The gate run logged `[agent-proxy]` 403s for test-fixture hosts (cdn.test, i.example, media.example, thumbs.tenor.com, and others). The suite passed. The fixtures reach outside hosts that the sandbox proxy refuses.

## Results folder
cloud-results/client-lows-f033096ba6-20261227T204305Z/
- head.txt, host.txt, cloud-setup.out, suite.out, suite.rc (rc=0), suite-gate.rc (rc=0), suite-e2e.out, suite-e2e.rc (rc=0)
- No probes directory: no part failed, so step 2 was skipped.

## Not done
- No code changed. Only the results folder is added.
- No PR opened, as the run requires.
