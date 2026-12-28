# Cloud unit review-lows-ui-d1834816c8-20261228T041620Z: report

Branch: cloud-test/review-lows-ui-d1834816c8-20261228T041620Z
Head (suite ran on): d1834816c8d77a4169f57d5c755b1de50b51891d
Verdict: GREEN. Both tiers rc=0. No repo code changed.

Usage gate: `cloud-gate: go week=40% stop 98%, test-only`; pinned digest matched.
Placement: hostname `vm`, path /home/user/machloket-client (not the owner's machine).
Setup: no MISSING, install FAILED, VERSION PROBLEM, npm ci FAILED, test user FAILED or test tree FAILED lines.
Setup note: container node is v22.24.0; CLAUDE.md asks for Node 24. Reported, not a setup failure.

Gate chain (suite as cloudtest), rc=0:
- format:check: passed (prettier --check, no output)
- check: `tsc --noEmit` passed, no output
- test: Test Files 382 passed (382); Tests 4919 passed (4919)
- build: built (Vite), rc=0
- Proxy notes: 20 connections refused with HTTP 403 by the agent proxy (cdn.test, cdn.tagfixture.test, i.example, media.example, thumbs.tenor.com, and 4 more). These are test-fixture hosts; the suite still passed.

E2E tier (suite as cloudtest), rc=0:
- check:e2e: passed
- test:e2e: 440 passed, 6 skipped (8.1m)
- Run with `--trace off`, which is not in the printed command. It only suppresses traces.
- Skipped-screenshot annotations (verbatim, all `pinShot skipped under CI`): blocked-bar.png, embed-rich-thumb.png, forward-card.png, header-icons.png, context-menu.png, invite-page.png, modal-errors.png, notify-bar.png, form-sheet-keyboard.png, recovery-bar.png, sheet-open.png, single-sheet-open.png, slash-popup.png (13 lines printed; the Playwright summary counts 6 skipped specs).

Probes: none, because no part failed.
MISSING lines: none.
Not done: nothing.
