Cloud unit task350-netlows-0347248329-20261225T095155Z: test-only run, all green.

Branch: cloud-test/task350-netlows-0347248329-20261225T095155Z
Head: 034724832920ecae0cbc82b92f95618b429ec7c8 (matches setup "test tree" line)

Usage gate: fetched, digest matched, verdict "cloud-gate: go week=76% stop 98%, test-only".
Setup: no MISSING / install FAILED / VERSION PROBLEM / npm ci FAILED / test user FAILED / test tree FAILED lines. Ran as cloudtest.

Gate chain (suite.out), rc=0 as cloudtest:
- format:check: pass
- check (tsc --noEmit): pass
- test (vitest): Test Files 359 passed (359); Tests 4509 passed (4509)
- build (vite): built in 610ms
- Last 5 lines of build: INEFFECTIVE_DYNAMIC_IMPORT warning, SOURCEMAP_BROKEN warning (build-revision plugin), "built in 610ms"

E2E tier (suite-e2e.out), rc=0 as cloudtest:
- check:e2e: pass
- test:e2e: 415 passed, 6 skipped (9.2m)

Skipped-screenshot annotations (verbatim, all from pinShot under CI=1):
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

Proxy notice: the gate chain printed [agent-proxy] 403 lines for fixture hosts (cdn.test, i.example, origin.example, media.example, and others). These are the test fixtures' own off-origin requests, refused by the sandbox proxy. Both tiers still exited 0.

Missing steps: none. No probes were needed (no failing parts).
Recorder rc: suite.rc=rc=0, suite-gate.rc=rc=0, suite-e2e.rc=rc=0.
No repo code changed; only cloud-results/task350-netlows-0347248329-20261225T095155Z/ was added.
