# task390r3 cloud test run: green

Branch: cloud-test/task390r3-3df875aded-20261227T201030Z
Head: 3df875aded98c38b84e8bc483dce20a5316d29da
Usage gate: go (test-only), digest verified.

Gate chain (format:check, check, test, build) as cloudtest: rc=0
Vitest: Test Files 378 passed (378); Tests 4860 passed (4860)
npm run check: tsc --noEmit, clean (no output)
npm run build tail: "✓ built in 757ms" (INEFFECTIVE_DYNAMIC_IMPORT and SOURCEMAP_BROKEN warnings, not failures)

E2E tier (check:e2e && test:e2e) as cloudtest: rc=0
Playwright: 438 passed, 6 skipped (9.7m)

Combined recorder status: suite.rc=rc=0, suite-gate.rc=rc=0, suite-e2e.rc=rc=0

MISSING lines: none. install FAILED, VERSION PROBLEM, npm ci FAILED, test user FAILED, test tree FAILED: none.
Setup note: host Node is v22.24.0 while CLAUDE.md asks for Node 24; no setup line flagged it.
Proxy note: the gate log shows 403s from the agent proxy for test-fixture hosts (cdn.test, i.example, media.example, thumbs.tenor.com and others). The suite still exited 0.

Skipped-screenshot annotations (verbatim, all 13):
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

Probes: none (no failing parts).
Repo code unchanged; results are under cloud-results/task390r3-3df875aded-20261227T201030Z/.
