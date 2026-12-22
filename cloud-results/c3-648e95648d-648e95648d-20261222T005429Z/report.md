# cloud-test c3-648e95648d suite report
head: 648e95648dc0fa49d8b041a9dd03808d9c5ff86d (run branch commit 2eb8de5f)
setup: no MISSING/FAILED lines; test tree matched HEAD; ran as cloudtest
gate chain (format:check, check, test, build): rc=0
  vitest: Test Files 322 passed (322); Tests 3613 passed (3613)
  check: tsc --noEmit silent (no output); build: built in 675ms
e2e (check:e2e, test:e2e --trace off): rc=0
  playwright: 220 passed (4.9m), 5 skipped
skipped-screenshot annotations (13):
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
agent-proxy: 20 connections refused 403 during gate run (cdn.test, i.example, etc.); no test failure attributed
probes: none (no failing part)
