---
id: TASK-409
title: Add BetMidrash Light theme and make BetMidrash family the default (Unit A)
status: In Progress
assignee: []
created_date: '2027-01-01T23:28:48Z'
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
Unit A of the BetMidrash theme family: add BetMidrash-Light sharing BetMidrash roles, shapes, hairline dividers, 2px corners, bronze notches, sign-in-only geometric lattice, and hollow 3:1 offline ring; group the BetMidrash family first in the Settings theme picker (Machloket) with all 6 older themes below (Classic); default unpicked users to BetMidrash-Light when prefers-color-scheme: light matches and BetMidrash otherwise without changing saved choices.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 BetMidrash-Light theme added with shared BetMidrash family roles, 1px hairline dividers, 2px control corners, bronze notches, sign-in-only geometric lattice, and hollow 3:1 offline status ring.
- [ ] #2 Settings Appearance theme picker groups/orders the BetMidrash family first (BetMidrash, BetMidrash Light, BetMidrash AMOLED under Machloket) with all 6 older themes preserved below under Classic.
- [ ] #3 Unpicked default resolves to BetMidrash-Light when prefers-color-scheme: light matches and BetMidrash otherwise; saved user theme choices are never overwritten.
- [ ] #4 All WCAG AA (4.5:1 text/links) and 3:1 component/focus/logo/splash contrast tests pass across all accent pairs (covering TASK-132, TASK-171, TASK-227).
- [ ] #5 Before/after 1280px and 412px screenshots (resting, focused, zoomed crops) reviewed and approved by owner before merge.
<!-- AC:END -->
