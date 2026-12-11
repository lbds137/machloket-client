# mc229-r3-green2-49d3713c43 report

Branch: cloud-test/mc229-r3-green2-49d3713c43-20261211T013651Z
Head (tree the suite ran on): 49d3713c439d879e22690982950c777a00dc7786 (setup "test tree:" matches)
Code changes: none. Only files added: cloud-results/mc229-r3-green2-49d3713c43-20261211T013651Z/

Usage gate: go (week=96% stop 98%, test-only)
Placement: host vm, cwd /home/user/machloket-client (not steamdeck or /home/deck)

Setup: chromium on PATH MISSING; test user cloudtest has chromium 159 installed; npm ci ok; no test user FAILED.

Chain (suite as cloudtest): rc=1
- format:check PASS; check PASS (tsc, no errors)
- test FAIL: vitest "Test Files 298 passed (299), Tests 3075 passed (3075), Errors 1 error"; unhandled
  "Failed to run the test .../src/webpage/brand.test.ts. Caused by: Cannot connect to the server in 60 seconds"
- build not reached (chain stopped at test)

E2E (suite as cloudtest, check:e2e && test:e2e --trace off): rc=0
- Playwright: 200 passed, 5 skipped (8.2m)

Probes (run alone as cloudtest, logs in probes/):
- test: rc=0, Test Files 299 passed (299), Tests 3078 passed (3078). Passed on rerun; the first run's failure was the 60 s browser-server connect timeout.
- build: rc=0 (built in 887ms). Extra probe: build never ran in the chain.

Skipped screenshot annotations (CI=1), verbatim from suite-e2e.out:
pinShot skipped under CI: blocked-bar.png / context-menu.png / embed-rich-thumb.png / form-sheet-keyboard.png / forward-card.png / header-icons.png / invite-page.png / modal-errors.png / notify-bar.png / recovery-bar.png / sheet-open.png / single-sheet-open.png / slash-popup.png

Proxy noise: agent-proxy 403 lines for test fixture hosts (cdn.test, i.example, cdn.example, media.tenor.com, etc.) appear in suite.out and probes/test.out. Not analysed.

Unfinished: the first chain's npm test flake is not diagnosed (not analysed per task). Whole-chain rc=1 stands as recorded.
