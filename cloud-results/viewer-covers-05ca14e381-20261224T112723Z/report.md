# viewer-covers-05ca14e381 test run

Branch: cloud-test/viewer-covers-05ca14e381-20261224T112723Z
Base/head (suite ran on): 05ca14e38168071a1fe4ab4a0101389aec632d0f
Host: vm, 4 CPUs, Ubuntu 24.04.5. Placement guard passed.

Usage gate: `cloud-gate: go week=65% stop 98%, test-only (reading 19 min old)`; pinned digest matched.
Setup: no MISSING / install FAILED / VERSION PROBLEM / npm ci FAILED / test user FAILED / test tree FAILED lines. Test tree matched the pinned commit.

Gate chain (suite.rc, as cloudtest): rc=0
- format:check, check (tsc, no output), test, build all passed.
- Vitest: Test Files 353 passed (353); Tests 4366 passed (4366).
- build tail: INEFFECTIVE_DYNAMIC_IMPORT warning (i18n.ts), SOURCEMAP_BROKEN warning (build-revision plugin), "built in 695ms".
- Agent-proxy refused 20 connections to test fixture hosts (cdn.test, origin.example, etc.) during the build/test run; the suite still passed.

E2E tier (suite-e2e.rc, as cloudtest): rc=0
- check:e2e and test:e2e passed. Playwright: 396 passed, 6 skipped (9.3m).
- Skipped-screenshot annotations (CI=1): pinShot skipped under CI for blocked-bar.png, embed-rich-thumb.png, forward-card.png, header-icons.png, context-menu.png, invite-page.png, modal-errors.png, notify-bar.png, form-sheet-keyboard.png, recovery-bar.png, sheet-open.png, single-sheet-open.png, slash-popup.png.

Aggregate: suite.rc=rc=0, suite-gate.rc=rc=0, suite-e2e.rc=rc=0.
Probes: none, since no part failed.
Unfinished: nothing.
