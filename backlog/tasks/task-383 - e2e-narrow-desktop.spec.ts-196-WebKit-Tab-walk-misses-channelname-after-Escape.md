---
id: TASK-383
title: e2e/narrow-desktop.spec.ts:196 WebKit Tab walk misses channelname after Escape
status: Done
assignee: []
created_date: '2026-12-27T09:06:31Z'
updated_date: '2026-12-27T15:56:00Z'
labels:
  - tests
dependencies: []
priority: low
ordinal: 307960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
1st sighting on PR #513 CI run 52083385412 (2026-12-27) on [webkit-phone] e2e/narrow-desktop.spec.ts:171 ('Tab does not stop at what a view covers'): after pressing Escape to close the search view (line 195), stops() returned ['typebox'] instead of ['channelname', 'typebox'] (line 196). Likely race between Escape closing searchView / uncovering the header and the faster batched Tab walk from TASK-371. Rerun passed.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-27 (PR #522, 2fa21ae3): Follow-up structural fix in utils/covers.ts (setSidePanelOpen / coverHiddenSidePanel) keeps #sideContainDiv inert in phone layout whenever neither members nor search holds it open, eliminating the WebKit discrete visibility transition vs closeTimer race seen on PR #521.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Shipped in PR #516 (1ce491da). Runtime trace confirmed #sideContainDiv stayed visible and non-inert during searchView's 300ms .searchViewClosing slide-out, letting Tab walk into #sideDiv member rows; marked #sideContainDiv inert via setCovered('searchClosing', '#sideContainDiv', true) and extracted finishSearchClose() (called on timeout, reopen, members open, layout widen, reinstall). Folded PR #506 e2e lows (shared tabStops helper in e2e/fixtures.ts + updated narrow-desktop comment).
<!-- SECTION:FINAL_SUMMARY:END -->
