# publicdocs2-abbed24a67 report
Branch: cloud-test/publicdocs2-abbed24a67-20261227T165617Z
Head: abbed24a67e5dad47ac4c3acac46c61865609cd4 (test tree matches)
Usage gate: admitted (test-only), digest verified.
Setup: no MISSING / install FAILED / VERSION PROBLEM / npm ci FAILED / test user FAILED / test tree FAILED lines.
Host note: setup reported node v22.24.0; CLAUDE.md names Node 24.
Gate chain (suite.out, as cloudtest): rc=0
  format:check: clean. check (tsc): clean. build: built OK.
  test: Test Files 371 passed (371); Tests 4689 passed (4689).
E2E tier (suite-e2e.out, as cloudtest): rc=0
  check:e2e clean. test:e2e: 432 passed, 6 skipped (9.1m).
  pinShot CI-skip annotations (13 lines, verbatim in suite-e2e.out): blocked-bar, embed-rich-thumb, forward-card, header-icons, context-menu, invite-page, modal-errors, notify-bar, form-sheet-keyboard, recovery-bar, sheet-open, single-sheet-open, slash-popup (.png each, "pinShot skipped under CI: <name>").
Deviation: the e2e run appended `-- --trace off` per harness guidance; the printed command did not include it.
Proxy notice: [agent-proxy] 403 refusals for test-fixture hosts (cdn.test, i.example, origin.example, etc.) during the run; the suite still passed.
No failing parts, so step 2 (probes) was skipped.
