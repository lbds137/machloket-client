# task214-28b47f65ba cloud test run report

Branch: cloud-test/task214-28b47f65ba-20261206T124131Z
Head (tree the suite ran on): 28b47f65bade9ee339e8eef5c8e2869b0c7d7db0
Usage gate: go (week=29% stop 98%, test-only). Placement: vm, /home/user/machloket-client.

Setup: rc 0. Lines to report:
- MISSING: chromium (host line, `chromium: MISSING`). Playwright installed its own chromium 159.0.8154.6 for the test user, so the browser tiers ran.
- No install FAILED, VERSION PROBLEM, npm ci FAILED, test user FAILED, or test tree FAILED lines.
- test tree: 28b47f65bade9ee339e8eef5c8e2869b0c7d7db0 (matches head.txt).
- Suite ran as cloudtest (`suite as cloudtest:` and `e2e as cloudtest:` lines present).

Gate chain (suite.out): rc=0, run as cloudtest.
- format:check: "All matched files use Prettier code style!"
- check (tsc): no output, passed.
- test: Test Files 291 passed (291); Tests 2853 passed (2853).
- build: built in 855ms.
- Last 5 lines of `npm run check`: header lines plus empty tsc output (no errors).
- Last 5 lines of `npm run build`: the INEFFECTIVE_DYNAMIC_IMPORT and SOURCEMAP_BROKEN warnings, then "built in 855ms".

e2e tier (suite-e2e.out): rc=0, run as cloudtest.
- check:e2e passed.
- test:e2e: 198 passed (8.5m), 5 skipped.
- Skipped-screenshot annotations (verbatim, all `pinShot skipped under CI`): blocked-bar.png, embed-rich-thumb.png, forward-card.png, header-icons.png, context-menu.png, invite-page.png, modal-errors.png, notify-bar.png, form-sheet-keyboard.png, recovery-bar.png, sheet-open.png, single-sheet-open.png, slash-popup.png.
- The 5 skipped tests are the ux-shots capture specs (E2E_SHOTS not set). Not a failure.

MISSING lines: none in the step-3 copy. probes not created (no failing parts).

Changes: only cloud-results/task214-28b47f65ba-20261206T124131Z/ (head.txt, host.txt, cloud-setup.out, suite.out, suite.rc, suite-e2e.out, suite-e2e.rc). No repo code touched.
Unfinished: nothing.
