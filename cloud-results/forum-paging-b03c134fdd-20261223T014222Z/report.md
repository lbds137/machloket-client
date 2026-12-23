# cloud-test forum-paging-b03c134fdd: suite run

Branch: cloud-test/forum-paging-b03c134fdd-20261223T014222Z
Base/head: b03c134fddd3b7a2910601605d6275eb90740615 (test tree matched)
Host: vm, 4 cores, 15 GB RAM, Ubuntu 24.04.5. Node v22.24.0 (CLAUDE.md asks for Node 24; setup printed no VERSION PROBLEM line).

Usage gate: go (week=2% stop 98%, test-only).

Setup: no MISSING, install FAILED, VERSION PROBLEM, npm ci FAILED, test user FAILED or test tree FAILED lines.

Gate chain (suite as cloudtest, /tmp/suite.rc = rc=1):
- format:check: passed
- check (tsc): passed, no output
- test (vitest): FAILED. Test Files 2 failed | 333 passed (335); Tests 5 failed | 3939 passed (3944)
  - forumPaging.test.ts: 4 failed (refused post search / dead network / 2xx non-JSON / 2xx null body; each "still shows the posts already loaded", TypeError reading 'size')
  - guildChannelMove.test.ts: 1 failed ("a deleted channel inside a category leaves the category too"; forum?.postDeleted is not a function)
- build: never ran (chain stopped at test)

Probe (npm run test alone, as cloudtest): reproduced the same 5 failures, rc=1. Full log in probes/test.out.

E2E tier (suite-e2e, /tmp/suite-e2e.rc = rc=0, as cloudtest):
- check:e2e passed
- test:e2e: 232 passed, 6 skipped (4.7m), rc=0
- Skipped-screenshot annotations (verbatim, "pinShot skipped under CI: <name>.png"): blocked-bar.png, embed-rich-thumb.png, forward-card.png, header-icons.png, context-menu.png, invite-page.png, modal-errors.png, notify-bar.png, form-sheet-keyboard.png, recovery-bar.png, sheet-open.png, single-sheet-open.png, slash-popup.png (13 lines; the count of 6 skipped tests is the spec-level skip total)

Not analysed, as instructed. The suite does not pass: the gate chain is red at npm test, and build did not run.

Artifacts: cloud-results/forum-paging-b03c134fdd-20261223T014222Z/ (cloud-setup.out, suite.out, suite.rc, suite-e2e.out, suite-e2e.rc, head.txt, host.txt, probes/test.out).
