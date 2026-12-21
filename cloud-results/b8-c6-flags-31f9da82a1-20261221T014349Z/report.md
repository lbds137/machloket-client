# cloud-test b8-c6-flags-31f9da82a1-20261221T014349Z report

Head: 31f9da82a1d42e0fc7f08b13f0f464755496f862 (test tree matched; setup `test tree:` line agrees). No repo code changed; only cloud-results/ added.

Gate usage: cloud-gate `go` (week=33% stop 98%, test-only). Digest checked OK.
Setup: npm ci ok; no MISSING / install FAILED / VERSION PROBLEM / npm ci FAILED / test user FAILED / test tree FAILED lines. Ran as user `cloudtest`.

## Gate chain (suite as cloudtest), rc=1
- format:check: passed
- check (tsc --noEmit): passed, silent (last 5 lines: no output)
- test (vitest), first run: 1 failed | 317 passed (318); Tests 1 failed | 3528 passed (3529). Failure: instanceFeatureFlags.test.ts > guild_discovery_enabled gating > "omits the Join button in Emoji lookup popup..." (AssertionError: expected null not to be null).
- build: not reached in the chain (chain stopped at test).

## Probes (run alone, same user)
- test re-run: rc=0; Test Files 318 passed (318); Tests 3529 passed (3529). The first-run failure did not reproduce; looks like a flake, not analysed further per instructions.
- build: rc=0; last lines: `✓ built in 513ms`. Warnings only (INEFFECTIVE_DYNAMIC_IMPORT, SOURCEMAP_BROKEN).

## e2e tier (check:e2e && test:e2e), rc=0
- Playwright: 220 passed (4.9m), 5 skipped.
- Skipped-screenshot annotations (13 unique, all `pinShot skipped under CI`): blocked-bar.png, context-menu.png, embed-rich-thumb.png, form-sheet-keyboard.png, forward-card.png, header-icons.png, invite-page.png, modal-errors.png, notify-bar.png, recovery-bar.png, sheet-open.png, single-sheet-open.png, slash-popup.png.

## Not done / notes
- The gate chain's overall rc is 1 because of the single unit-test failure on the first run; the re-run is green. Suite counted as not cleanly green on the first pass.
- Agent-proxy 403 lines (cdn.test, i.example, etc.) appeared during test runs; these are test-fixture hosts, reported only.
