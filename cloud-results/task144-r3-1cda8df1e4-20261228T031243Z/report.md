# task144-r3-1cda8df1e4 report

Branch: cloud-test/task144-r3-1cda8df1e4-20261228T031243Z
Base / tree: 1cda8df1e483f9ca5466b0762359e74779ce4e2a (setup "test tree" matches)

Placement guard: hostname vm, 4 cores, /home/user/machloket-client. Not the owner's machine.
Usage gate: sha256 pinned, verdict "cloud-gate: go week=87% stop 98%, test-only (reading 14 min old)", rc 0.
Setup: no MISSING, install FAILED, VERSION PROBLEM, npm ci FAILED, test user FAILED or test tree FAILED lines.

Gate chain (suite as cloudtest): rc=0
  - Test Files 382 passed (382); Tests 4913 passed (4913)
  - check tail: `npx tsc -p tsconfig.json --noEmit` (no output, exit 0)
  - build tail: "✓ built in 620ms"
  - Warnings only (not failures): INEFFECTIVE_DYNAMIC_IMPORT on src/webpage/i18n.ts; SOURCEMAP_BROKEN from build-revision plugin.

e2e tier (e2e as cloudtest): rc=0
  - check:e2e and test:e2e passed; Playwright: 440 passed (9.1m), 6 skipped
  - 13 "pinShot skipped under CI" annotations (verbatim in suite-e2e.out).

Proxy notes during gate chain: [agent-proxy] refused 20 connections (cdn.test, cdn.tagfixture.test, i.example, media.example, thumbs.tenor.com, and 4 more). Test-fixture hosts; the suite still passed.

Step 2 (failing-part probes): skipped, no failing parts.
Results committed under cloud-results/task144-r3-1cda8df1e4-20261228T031243Z/ (no repo code changed).
