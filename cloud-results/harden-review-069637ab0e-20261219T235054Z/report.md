# harden-review-069637ab0e: suite run report
Branch: cloud-test/harden-review-069637ab0e-20261219T235054Z
Head (suite tree): 069637ab0e35defbf1b936abcdb9015d6a82f798
Usage gate: go (week 94%, stop 98%, test-only); pinned digest verified.
Setup: no MISSING, install FAILED, VERSION PROBLEM, npm ci FAILED, test user FAILED or test tree FAILED lines. Suite ran as cloudtest.
Gate chain (suite.out): rc=0. format:check clean; check (tsc) clean; build rc=0 (built in 684ms).
Vitest: Test Files  310 passed (310); Tests  3327 passed (3327).
E2E (suite-e2e.out): rc=0 for check:e2e and test:e2e. Playwright: 213 passed (9.5m), 5 skipped.
Skipped under CI, all pinShot (13 annotations, suite-e2e.out lines 46-237):
blocked-bar, embed-rich-thumb, forward-card, header-icons, context-menu, invite-page, modal-errors, notify-bar,
form-sheet-keyboard, recovery-bar, sheet-open, single-sheet-open, slash-popup (each "pinShot skipped under CI: <name>.png").
Probes: not run (no failing part). Setup reports node v22.23.5; CLAUDE.md names Node 24.
Agent-proxy 403s during the run (cdn.test, i.example, etc.) are logged; tests still passed.
