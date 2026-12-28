---
id: TASK-368
title: 'Review lows: membersView and searchView history markers (PR #467)'
status: Done
assignee: []
created_date: '2026-12-26T20:56:11Z'
updated_date: '2026-12-28T04:38:26Z'
labels:
  - review-lows
  - navigation
dependencies: []
priority: low
type: chore
ordinal: 292960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Split from TASK-350 (PR #467, verified open on main):

- Decide whether to fix the close->reopen race so membersView isn't left open without a marker, together with searchView.
- Make the marker reuse branch consistent between membersView and searchView (skip vs replaceState), and loosen the test's replaceSpy payload check to match.
- (Optional) Move the shared marker-seat and skip-landing logic into src/webpage/utils/historyMove.ts.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
PR #516 (TASK-383, r1 PASS 0M/4L, merged 1ce491da): (1) break or document the membersView <-> searchView import cycle (e.g. register before-members-open hook or extract shared panel-residue reset); (2) check where keyboard focus goes when a search result is activated with Enter now that teardown() marks #sideContainDiv inert immediately, and test it; (3) comment why teardown() clears closeTimer inline instead of calling finishSearchClose(); (4) optionally split the 4-scenario searchView.test.ts inert test and assert .searchViewClosing is cleared on members open.

2026-12-27 (PR #517, 7b5a1069): Shipped all four PR #516 lows (broke membersView <-> searchView cycle via setBeforeMembersOpen, added teardown closeTimer inline comment, asserted .searchViewClosing cleared on members open, and tested Enter activation focus on search result). Added PR #517 r1 PASS (0M/6L) lows for this area: (5) consider making setBeforeMembersOpen warn or append if a second caller registers; (6) drive the search-result Enter focus test through the production click handler.

2026-12-27 (PR #522, 2fa21ae3): Shipped close->reopen history marker race fix (suppressPop re-seat in consumeMembersPop/consumeSearchPop) and aligned marker reuse across membersView and searchView. Added PR #522 r1 PASS (0M/8L) low (5): tighten afterEach inert check in membersView.test.ts:63 and searchView.test.ts:66 to assert panel.inert === inPhoneLayout() instead of excluding #sideContainDiv.

2026-12-27: Closed — all remaining items shipped in PR #537 (844391ca, r1 PASS 0M/6L).
<!-- SECTION:NOTES:END -->
