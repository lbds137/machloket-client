---
id: TASK-411
title: Icon danger/off 3:1 contrast on WHITE/Light/Dark-Accent and .friendProf scrim
status: In Progress
assignee: []
created_date: '2027-01-02T04:09:10Z'
updated_date: '2027-01-02T10:53:30Z'
labels:
  - a11y
  - themes
dependencies: []
priority: medium
ordinal: 334960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Surfaced in TASK-410 (Unit B Part 2) fresh-context diff review (pre-existing colours, now tokenized as --icon-danger and --icon-off). --icon-danger (var(--red)) falls below WCAG 1.4.11 3:1 on WHITE-theme (--dock-bg 2.08:1, --secondary-bg 2.40:1, --secondary-hover 2.06:1, --channels-bg 2.62:1, --typebox-bg 2.70:1), Light-theme (--primary-bg 2.41:1, --dock-bg 1.83:1, --secondary-bg 1.83:1, --secondary-hover 2.15:1, --channels-bg 2.80:1, --typebox-bg 2.89:1), and Dark-Accent-theme clamped #5865F2 (--primary-bg 2.56:1, --typebox-bg 2.30:1). --icon-off (60% of --icon-resting, identical to prior opacity: 0.6) falls below 3:1 on BetMidrash-Light (2.78-2.92:1; .friendProf #0000009e scrim 1.57:1), WHITE (2.44-2.73:1; .friendProf 1.74:1), Light (2.39-2.93:1; .friendProf 1.25:1), Onyx (2.99:1), and Dark-Accent (2.85:1). Also fold non-colour/test follow-ups from TASK-410 review (M5/L1/L2: reduced-motion fade note, contrast assertions for --icon-danger/--icon-off, iframe isolation for hover tests, actAsButton focus test).
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
PR #558 review L6: src/webpage/user.ts:2146 classList.remove omits svg-hasfriend; new .svgicon.svg-hasfriend rule outranks other icon classes when moving from friend back to add-friend.

Context-menu danger label (contextmenu.ts:103) now uses var(--icon-danger) to match its icon across all themes; BetMidrash-Light and light no-theme mix --icon-danger to color-mix(in srgb, var(--red) 85%, black) so both label and icon clear 4.5:1 AA on --secondary-bg and --secondary-hover.
<!-- SECTION:NOTES:END -->
