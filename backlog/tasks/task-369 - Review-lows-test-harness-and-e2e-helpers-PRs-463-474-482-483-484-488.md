---
id: TASK-369
title: >-
  Review lows: test harness and e2e helpers (PRs #463, #474, #482, #483, #484,
  #488)
status: Done
assignee: []
created_date: '2026-12-26T20:56:12Z'
updated_date: '2026-12-27T04:53:18Z'
labels:
  - review-lows
  - e2e
  - testing
dependencies: []
priority: low
type: chore
ordinal: 293960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Split from TASK-350 (verified open on main; shipped PR #463/#484 items dropped, PR #483 pageNav JSDoc folded into TASK-130):

- (Optional) Extract the repeated userinfos snapshot/restore (swRefreshAccount, accountSwitchEnded, apiFetch, accountRemove) into a shared helper in src/webpage/test/setup.ts.
- (Optional) Restore Symbol.for(Symbol.keyFor(...)) round-trip in src/webpage/test/setup.test.ts test 3 if registry identity needs pinning.
- (Optional) Drop the unused instance parameter from expectedInviteUrl in src/webpage/bot.test.ts.
- (Optional) Source scan ensuring ...ForTests exports are only imported by *.test.ts files.
- (Optional) Export a shared interactionPosts(mockInstance) helper from e2e/fixtures.ts and reuse it in modal-validation.spec.ts, modal-server-errors.spec.ts, phone-layout.spec.ts, select-sheet.spec.ts, and single-select-sheet.spec.ts.
- (Optional) Centralize hardcoded localhost:4173 preview origin across e2e files (fixtures.ts, mock/index.ts, full-storage-login.spec.ts, two-tab-rekey.spec.ts) if moving off 4173 later.
- (Optional) Extract a mockClock() helper in src/webpage/utils/sessionOnlyNavigation.test.ts (PR #483).
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-26 (PR #499, TASK-130 round-3 review lows):
- Extract the repeated full-localStorage stub (5x in e2e/full-storage-login.spec.ts, 2x in e2e/full-storage-boot.spec.ts) into a shared stubFullLocalStorage(page) helper in e2e/fixtures.ts.
- (Optional) Track a real bfcache e2e test with --enable-features=BackForwardCache (current e2e dispatches synthetic PageTransitionEvent).

2026-12-26 (PR #500, TASK-363 round-2 review lows):
- Consider folding e2e-webkit into e2e in .github/workflows/ci.yml with a browser matrix axis (avoids duplicating pinned action SHAs across two jobs).
- Optionally make test:e2e:webkit in package.json avoid inline POSIX PW_WEBKIT=1 env syntax if Windows contributors run it locally.
- Note: e2e/sticker-picker.spec.ts uses synthetic dispatchEvent('touchmove') on WebKit (covers closeIfOutside listener, weaker than real wheel/touch scroll).

2026-12-26 (PR #501, TASK-323 round-1 review low):
- Add a one-line comment on MOCK_LOGIN_RESPONSE in e2e/mock/index.ts explaining why it carries both partial user_settings and full settings (which login.ts reads vs what the contract requires) so future readers don't deduplicate them.

2026-12-26 (PR #502, TASK-364 round-1 review lows):
- In src/webpage/utils/sessionOnlyNavigation.test.ts reset(), call resetSettingOverlayForTests() before vi.useRealTimers() so any pending fake carry cleanup timer is cleared on the fake clock.
- In the non-own persisted-pageshow adopt test in src/webpage/utils/sessionOnlyNavigation.test.ts, explicitly set or remove ACCOUNT_HANDOFF_BASE_KEY instead of leaving this page's own base key in place.

2026-12-26: Shipped in PR #503 (merged 51604065; round 1 BLOCK 1H/7L, round 2 PASS 0M/3L; cloud-test r1 & r2 green; CI unit, hosting, e2e chromium 1/2, e2e webkit 1/2, gate all green). Informational sticker-picker.spec.ts touchmove note is already documented in-file (lines 160-166, 210-214). Standalone real-bfcache e2e item split to a new card; PR #503 round-2 review lows logged on a new testing review-lows card.
<!-- SECTION:NOTES:END -->
