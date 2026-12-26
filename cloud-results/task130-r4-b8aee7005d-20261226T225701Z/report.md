# task130-r4 cloud test run report

Branch: cloud-test/task130-r4-b8aee7005d-20261226T225701Z
Base / HEAD: b8aee7005db62f9f89ad2e7869d6037a297333b8 (test tree matches setup's `test tree:` line)
Host: vm, 4 cores, Ubuntu 24.04.5 LTS. Placement guard passed (not steamdeck, not /home/deck).
Usage gate: `cloud-gate: go week=88% stop 98%, test-only (reading 9 min old)`, rc=0; pinned digest matched.
Setup: no MISSING, install FAILED, VERSION PROBLEM, npm ci FAILED, test user FAILED or test tree FAILED lines.
  Note: setup reported node v22.24.0; CLAUDE.md asks for Node 24. Not flagged by setup, reported as seen.

Gate chain (suite.out, as cloudtest, rc=0):
  format:check, check, test, build all passed.
  Vitest: Test Files 359 passed (359); Tests 4594 passed (4594); Duration 109.25s.
  build tail: `built in 825ms`; warnings INEFFECTIVE_DYNAMIC_IMPORT and SOURCEMAP_BROKEN (build-revision) printed, build exited 0.
  Proxy notice: 20 connections refused (403) to test-fixture hosts (cdn.test, i.example, origin.example, media.example, cdn.tagfixture.test and 3 more) during the test run.

E2E tier (suite-e2e.out, as cloudtest, rc=0):
  check:e2e and test:e2e passed; Playwright: 422 passed, 6 skipped (9.9m), run with --trace off.

Skipped-screenshot annotations (CI=1 from env file; DOM asserts still ran), verbatim:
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

Probes (step 2): not run, no failing parts.
Nothing unfinished. No code changed; only cloud-results/task130-r4-b8aee7005d-20261226T225701Z/ is added.
