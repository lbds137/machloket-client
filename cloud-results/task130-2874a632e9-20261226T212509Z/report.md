# task130 cloud test run

Branch: cloud-test/task130-2874a632e9-20261226T212509Z
Base/head: 2874a632e9201dbf8bed0516432e0b72d00c539e (test tree matched)

Usage gate: go (week=87% stop 98%, test-only), digest verified.
Setup: no MISSING / install FAILED / VERSION PROBLEM / npm ci FAILED / test user FAILED / test tree FAILED lines.

Gate chain (suite as cloudtest), rc=0:
- format:check, check (tsc, silent pass), test, build all passed.
- vitest: Test Files 359 passed (359); Tests 4586 passed (4586).
- build: built successfully.
- Proxy 403 lines in suite.out come from fixture hosts (*.test, *.example) requested by tests.

E2E tier (suite as cloudtest), rc=0:
- check:e2e passed; test:e2e run with --trace off.
- Playwright: 422 passed (8.6m), 6 skipped.
- Skipped annotations (verbatim): pinShot skipped under CI: blocked-bar.png, embed-rich-thumb.png, forward-card.png, header-icons.png, context-menu.png, invite-page.png, modal-errors.png, notify-bar.png, form-sheet-keyboard.png, recovery-bar.png, sheet-open.png, single-sheet-open.png, slash-popup.png (13 lines listed, 6 counted as skipped by Playwright; see suite-e2e.out).

Probes: none (no failing parts).
Recorder: suite.rc=rc=0, suite-gate.rc=rc=0, suite-e2e.rc=rc=0.
Nothing unfinished.
