# r255f-retry-21cf519cae: suite run report

Branch: cloud-test/r255f-retry-21cf519cae-20261203T141602Z
Head: 21cf519cae42eaef3ab312efcf02c5fff63036d1 (matches setup's test tree line)
Placement: host `vm`, path /home/user/machloket-client (not the Deck). Proceeded.
Usage gate: cloud-gate: go week=77% stop 98%, test-only (reading 17 min old). Digest OK.
Code changes: none. Only cloud-results/r255f-retry-21cf519cae-20261203T141602Z/ added.

## Tiers (run as user cloudtest)
- Gate chain (format:check, check, test, build): rc=0
- e2e tier (check:e2e, test:e2e): rc=0
- Step 2 (failing-part probes): skipped, no failing parts.

## Summaries
- vitest: Test Files 288 passed (288); Tests 2710 passed (2710)
- npm run check: tsc silent, no output beyond the header
- npm run build: last 5 lines (ANSI stripped):
[INEFFECTIVE_DYNAMIC_IMPORT] src/webpage/utils/utils.ts is dynamically imported by src/webpage/utils/apiFetch.ts but also statically imported by src/webpage/404.ts, src/webpage/audio/page.ts, src/webp

[plugin build-revision] [SOURCEMAP_BROKEN] Sourcemap is likely to be incorrect: a plugin (build-revision) was used to transform files, but didn't generate a sourcemap for the transformation. Consult t

✓ built in 765ms
- Playwright: 197 passed (7.6m), 5 skipped

## Setup and host notes
- MISSING: chromium (host PATH). Setup reports `chromium: MISSING` at host level; the cloudtest user got chromium 159.0.8154.6 installed, and the browser tiers ran on it.
- No install FAILED, VERSION PROBLEM, npm ci FAILED, test user FAILED or test tree FAILED lines. Setup: npm ci ok, 84 packages.
- Step 3 MISSING lines: none.

## Skipped-screenshot annotations (CI=1, verbatim, one per line)
pinShot skipped under CI: blocked-bar.png
pinShot skipped under CI: context-menu.png
pinShot skipped under CI: embed-rich-thumb.png
pinShot skipped under CI: form-sheet-keyboard.png
pinShot skipped under CI: forward-card.png
pinShot skipped under CI: header-icons.png
pinShot skipped under CI: invite-page.png
pinShot skipped under CI: modal-errors.png
pinShot skipped under CI: notify-bar.png
pinShot skipped under CI: recovery-bar.png
pinShot skipped under CI: sheet-open.png
pinShot skipped under CI: single-sheet-open.png
pinShot skipped under CI: slash-popup.png
Unfinished: nothing.
