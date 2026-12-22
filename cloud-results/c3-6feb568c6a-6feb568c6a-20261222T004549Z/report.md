# Cloud unit c3-6feb568c6a run report

Branch: cloud-test/c3-6feb568c6a-6feb568c6a-20261222T004549Z
Head (tree the suite ran on): 6feb568c6ab544f94ed777b6b724c239a845e02d
Placement: vm, 4 CPUs, /home/user/machloket-client (not the Deck).
Usage gate: admitted (sha pin matched; "cloud-gate: go week=53% stop 98%, test-only").
Setup: no MISSING / install FAILED / VERSION PROBLEM / npm ci FAILED / test user FAILED / test tree FAILED lines.
Setup note: host node is v22.24.0; CLAUDE.md asks for Node 24. Setup printed no VERSION PROBLEM, so not reported as one.

Gate chain as cloudtest (format:check && check && test && build): rc=0
- format:check: All matched files use Prettier code style!
- check: tsc --noEmit, no output (exit 0)
- test: Test Files 322 passed (322); Tests 3610 passed (3610)
- build: built in 618ms (INEFFECTIVE_DYNAMIC_IMPORT and SOURCEMAP_BROKEN warnings, not failures)

E2E as cloudtest (check:e2e && test:e2e): rc=0
- Playwright: 220 passed (5.6m), 5 skipped
- Skipped-screenshot annotations (CI=1, verbatim, 13 lines):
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

No failing parts, so no probes were run. Nothing in the repo code was changed; only cloud-results/ was added.
