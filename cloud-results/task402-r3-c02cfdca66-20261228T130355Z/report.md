# task402-r3-c02cfdca66 report

Branch: cloud-test/task402-r3-c02cfdca66-20261228T130355Z
HEAD (tree tested): c02cfdca667eaa67ce0b09f5247adcf51187e882
Usage gate: go (week=48% stop 98%, test-only); pinned digest matched.
Setup: test tree matched the commit; npm ci ok; suite ran as user cloudtest (no root fallback).
Host note: setup reported node v22.24.0 and npm 10.9.9; CLAUDE.md asks for Node 24. Not a setup MISSING line, but flagged.

Gate chain (format:check && check && test && build): rc=0 (suite.rc)
  format:check: clean
  check (tsc --noEmit): silent, no errors
  test (vitest): Test Files 387 passed (387); Tests 5016 passed (5016)
  build (vite): built in 693ms, last lines are dist/webpage asset listings (dist/webpage/app.html 8.64 kB)
e2e tier (check:e2e && test:e2e): rc=0 (suite-e2e.rc). Playwright: 446 passed, 6 skipped (8.9m).
  Command ran as `npm run test:e2e -- --trace off` (the trace flag from the harness note; not in the printed line).
Combined suite.rc recorded rc=0 (gate rc=0, e2e rc=0).

Skipped-screenshot annotations (CI=1, verbatim, 13 pinShot skips in suite-e2e.out):
  pinShot skipped under CI: blocked-bar.png ... slash-popup.png (13 total; 6 skipped tests)
Network: agent-proxy refused 20 connections to external hosts (cdn.test, i.example, media.example, thumbs.tenor.com, etc.) during the gate run; tests still passed.

Missing steps: none. Failing parts: none, so no probes were run.
Nothing unfinished.
