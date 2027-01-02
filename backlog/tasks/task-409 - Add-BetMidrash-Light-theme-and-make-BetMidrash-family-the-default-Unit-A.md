---
id: TASK-409
title: Add BetMidrash Light theme and make BetMidrash family the default (Unit A)
status: Done
assignee: []
created_date: '2027-01-01T23:28:48Z'
updated_date: '2027-01-02T01:50:41Z'
labels:
  - themes
  - accessibility
  - ui
dependencies: []
priority: high
ordinal: 332960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Unit A of the BetMidrash theme family: add BetMidrash-Light sharing BetMidrash roles, shapes, hairline dividers, 2px corners, bronze notches, sign-in-only geometric lattice, and hollow 3:1 offline ring; group the BetMidrash family first in the Settings theme picker (Machloket) with all 6 older themes below (Classic); default unpicked users to BetMidrash-Light when prefers-color-scheme: light matches and BetMidrash otherwise, following OS changes live via watchSystemTheme() under storage schema v3 (pre-v3 saved "Onyx" treated as unpicked per owner approval on 2027-01-01; all other saved choices and explicit v3 "Onyx" kept); clamp role-colour text contrast to WCAG AA (>= 4.5:1) across BetMidrash, BetMidrash AMOLED, and BetMidrash Light only while leaving Classic themes untouched.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 BetMidrash-Light theme added with shared BetMidrash family roles, 1px hairline dividers, 2px control corners, bronze notches, sign-in-only geometric lattice, and hollow 3:1 offline status ring.
- [x] #2 Settings Appearance theme picker groups/orders the BetMidrash family first (BetMidrash, BetMidrash Light, BetMidrash AMOLED under Machloket) with all 6 older themes preserved below under Classic.
- [x] #3 Unpicked default resolves to BetMidrash-Light when prefers-color-scheme: light matches and BetMidrash otherwise, tracking OS changes live via watchSystemTheme() without freezing on disk when other settings are saved. Storage schema v3 treats pre-v3 saved "Onyx" (and legacy localStorage["theme"] === "Onyx") as unpicked (explicitly approved by owner on 2027-01-01); all other saved theme choices and explicit v3 "Onyx" picks are preserved.
- [x] #4 All WCAG AA (4.5:1 text/links, including display-only role-colour contrast clamping across BetMidrash, BetMidrash AMOLED, and BetMidrash Light while leaving Classic themes untouched) and 3:1 component/focus/logo/splash contrast tests pass across all accent pairs (covering TASK-132, TASK-171, TASK-227).
- [x] #5 Before/after 1280px and 412px screenshots (resting, focused, role-coloured names on BetMidrash/AMOLED/Light, zoomed crops) reviewed and approved by owner on 2027-01-01 before merge.
- [x] #6 PR #557 passes claude-review and CI, merges via automerge, and live deployment is verified in both light and dark OS modes.
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Owner approved on 2027-01-01 after reviewing 1280px and 412px before/after screenshots and zoomed crops:
- BetMidrash Light theme and device-following BetMidrash default.
- Storage schema v3 treating pre-v3 saved "Onyx" (and legacy localStorage["theme"] === "Onyx") as unpicked so existing default-Onyx users move to the OS-following BetMidrash default while all other saved themes and explicit v3 "Onyx" picks stay unchanged.
- Live OS light/dark tracking via watchSystemTheme() for users without an explicit theme choice.
- Display-only WCAG AA (>= 4.5:1) role-colour contrast clamping across BetMidrash, BetMidrash AMOLED, and BetMidrash Light only (Classic themes untouched).
<!-- SECTION:NOTES:END -->
