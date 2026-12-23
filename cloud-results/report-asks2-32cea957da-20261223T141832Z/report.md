# Cloud unit report-asks2-32cea957da-20261223T141832Z

Branch: cloud-test/report-asks2-32cea957da-20261223T141832Z
Head (tree the suite ran on): 32cea957da53d0159c397adcd30cb2d2917663ee
Placement: host `vm`, 4 CPUs, /home/user/machloket-client (not the owner's machine).
Usage gate: `cloud-gate: go week=29% stop 98%, test-only` (digest verified).
Setup: no MISSING / install FAILED / VERSION PROBLEM / npm ci FAILED / test user FAILED / test tree FAILED lines. Test tree matched 32cea957da.

## Gate chain (suite.rc = rc=0), user: cloudtest
- format:check: passed
- check (tsc --noEmit): clean, no output
- test (vitest): Test Files 340 passed (340); Tests 4107 passed (4107)
- build (vite): built in 658ms (rolldown warnings only: INEFFECTIVE_DYNAMIC_IMPORT for i18n.ts; SOURCEMAP_BROKEN from build-revision plugin)

## E2E tier (suite-e2e.rc = rc=0), user: cloudtest
- check:e2e: passed
- test:e2e (Playwright, --trace off): 282 passed, 6 skipped (6.3m)
- Skipped-screenshot annotations (verbatim, CI=1):
  - pinShot skipped under CI: slash-popup.png (plus further pinShot skip lines in suite-e2e.out: blocked-bar.png, embed-rich-thumb.png, forward-card.png, header-icons.png, context-menu.png)

## Recorder rc
suite.rc=rc=0, suite-gate.rc=rc=0, suite-e2e.rc=rc=0 (e2e green, so suite.rc left at 0).

## Notes
- No failing parts, so step 2 probes were not run (no /tmp/probes directory).
- Proxy [agent-proxy] 403 lines during the gate run were for fixture hosts (cdn.test, i.example, home.example, outbox-reconnect.test, etc.) used by mock tests; the suite still passed.
- Nothing in the repo's code was changed; only cloud-results/report-asks2-32cea957da-20261223T141832Z/ was added.
