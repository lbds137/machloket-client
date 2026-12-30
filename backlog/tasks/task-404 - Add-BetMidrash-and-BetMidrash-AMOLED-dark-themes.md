---
id: TASK-404
title: Add BetMidrash and BetMidrash AMOLED dark themes
status: Done
assignee: []
created_date: '2026-12-29T23:44:29Z'
updated_date: '2026-12-30T04:04:39Z'
labels: []
dependencies: []
priority: medium
type: feature
ordinal: 328960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Add two new dark themes alongside the existing themes without modifying any existing theme, the default theme, or the layout. (a) BetMidrash: midnight indigo grounds (#0e1019 and #121522), crisp ivory ink, violet primary (#7d6cf0), links (#8dc8ff), burnished bronze-gold notches (#e3b868), hairline dividers, 2px control corners, and a faint geometric lattice backdrop behind the sign-in page only (never behind chat). (b) BetMidrash AMOLED: darker companion using the same accents, ink, and touches on true black (#000000) main backgrounds (chat, lists, sign-in), with raised surfaces (menus, cards, inputs, hover, selected row) distinct from black and hairline borders where fill alone is not enough, and no lattice/glow unless true black between lines, following the existing Onyx theme pattern. List both themes together in Settings so their pairing is clear (final labels approved with screenshots).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Existing themes, default theme, and layout remain unchanged
- [x] #2 BetMidrash adds midnight indigo palette (#0e1019, #121522, #7d6cf0, #8dc8ff, #e3b868), hairline dividers, 2px control corners, and sign-in-only faint geometric lattice
- [x] #3 BetMidrash AMOLED uses true black (#000000) main surfaces with distinct raised surfaces and hairline borders following the existing Onyx pattern
- [x] #4 Both themes pass darkThemeContrast.test.ts and themeAccentContrast.test.ts across all accents including #000000 and #ffff00 (4.5:1 text, 3:1 UI/focus, spoiler bars visible)
- [x] #5 Draft PR passes CI and review, and real-page screenshots at 1280px and 412px are approved before merge
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Approved by owner (both themes live, orphan icons/home.svg removed, 3:1 hollow #b8c2dc offline ring verified on 1280px and 412px screenshots).
<!-- SECTION:NOTES:END -->
