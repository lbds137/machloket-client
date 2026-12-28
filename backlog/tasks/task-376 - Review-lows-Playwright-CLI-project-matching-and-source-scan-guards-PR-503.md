---
id: TASK-376
title: 'Review lows: Playwright CLI project matching and source-scan guards (PR #503)'
status: Done
assignee: []
created_date: '2026-12-27T04:53:16Z'
updated_date: '2026-12-28T06:29:51Z'
labels:
  - review-lows
  - e2e
  - testing
dependencies: []
priority: low
type: chore
ordinal: 300960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
From PR #503 (TASK-369) claude-review round 2 (PASS, 0M/3L; item 2 confirmed green by CI e2e (webkit, 1|2)):

- Simplify requestedWebKitProject in playwright.config.ts: drop redundant p === 'webkit-phone' check (covered by startsWith), support variadic --project values and case-insensitive/glob matching (e.g. WebKit-phone / *webkit*), and drop -p (not a Playwright short flag).
- Mention nested template literals inside ${...} in src/webpage/testOnlyExportsGuard.test.ts header comment as a known scanning limitation.
- (Placement note) Consider extracting a shared source-scan glob helper in src/webpage/test/ for navigationGuard, rawFetch, hardcodedText, ownLinks, and testOnlyExportsGuard.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-27 (PR #505 review lows, test harness): (1) Raise 250 ms hung timeout in src/webpage/messageSend.test.ts rAF-stalled test (or switch to vi.waitFor); (2) clear those race setTimeout handles on settle; (3) add a comment or source-scan guard ensuring any new test registering /service.js is added to SERVICE_WORKER_TEST_FILES (src/webpage/utils/vitestProjects.ts); (4) optional: consider moving Node-side build/test config helpers out of src/webpage/utils/ if more accumulate.

2026-12-27 (PR #506 review lows, e2e): (1) Extract shared tabStops(page, ids, presses) helper in e2e/fixtures.ts for e2e/narrow-desktop.spec.ts and e2e/tab-order.spec.ts; (2) reword comment in e2e/narrow-desktop.spec.ts stops() from 'all 4 containment checks' to not hardcode targets.length.

2026-12-27 (PR #507 review lows, .claude/cloud/setup.sh + setup.probe.sh): (1) Pin real playwright-core --dry-run output format with a captured fixture; (2) limit root-installed packages to expected shape or locked nativeDeps list; (3) set DEBIAN_FRONTEND=noninteractive on root apt-get install and check 300s timeout; (4) merge pw_apt_update with existing apt-update retry loop; (5) move second pkill -KILL before root apt calls and check probe ordering against last runuser; (6) widen git config scrub or switch to allowlist; (7) prune objects reachable only from deleted refs or clone instead of copying .git; (8) add probe cases for dry-run failure with no header, count mismatch, apt install/update failure, and unsafe first-position token.

2026-12-27 PR #510 (TASK-382, 4L): (1) registerSignupCode.test.ts beforeEach resets userinfos/activeuser but in-memory cookieModeHosts is not reset; (2) e2e/register-signup-code.spec.ts does not assert /channels/@me navigation (mock returns 204); (3) optional captureRegister / signup-code locator helper in e2e/register-signup-code.spec.ts; (4) optional JSON.stringify(body) leak check instead of top-level Object.values.

2026-12-27: PR #516 (1ce491da) folded both PR #506 e2e lows (shared tabStops(page, ids, presses) in e2e/fixtures.ts for narrow-desktop.spec.ts and tab-order.spec.ts, and updated narrow-desktop stops() comment).

2026-12-27 (PR #523 public docs r2 PASS 0M/3L): (1) note in docs/hosting.md that MACHLOKET_DEFAULT_INSTANCE_URL takes precedence over docs/local/instances.json; (2) drop /healthz from the static-host no-store list or mark Caddy-only; (3) optionally add docs/ops/railway-hosting.md and howToStaticallyHost.md to docsConsistency.test.ts link checks (and check heading anchors).

2026-12-27: PR #527 (0b3d3173) folded all three PR #523 public docs lows (docs/hosting.md precedence note, Caddy-only /healthz note, docsConsistency.test.ts link + heading-anchor coverage for railway-hosting.md and howToStaticallyHost.md). New PR #527 r1 PASS lows (0M/7L): (1) slug whitespace with single \s instead of \s+ to match GitHub em-dash double-hyphens; (2) keep underscore _ in heading slugs; (3) match fence kind/length and consider setext headings; (4) decodeURIComponent anchors before comparing; (5) check same-document #anchor links or document exclusion; (6) name POST /interactions in docs/driving-the-composer.md attachment recipe; (7) reword 'When both are set' in docs/hosting.md.

2026-12-27 (PR #536 TASK-144 r3 PASS 0M/4L, a0a202bc): (1) separate HCAPTCHA_APEX comment from module header or make JSDoc in contentSecurityPolicy.ts:22; (2) replace async IIFE inside ternary in e2e/csp.spec.ts:187-199 with plain if; (3) assert WebKit escaped-URL and CSP violation lists before outcome (or expect.soft outcome) in e2e/csp.spec.ts so failures report cause; (4) optionally derive captureMockAuthState escaped-request message from OFF_PREVIEW_MESSAGE in e2e/fixtures.ts:191.

2026-12-28: Shipped in PR #540 (9286ab3c). PR #507 .claude/cloud/setup.sh + setup.probe.sh lows split to dedicated cloud-setup card; remaining optional notes + PR #540 r1 lows folded into TASK-395.

Cloud-setup card ID: TASK-398.
<!-- SECTION:NOTES:END -->
