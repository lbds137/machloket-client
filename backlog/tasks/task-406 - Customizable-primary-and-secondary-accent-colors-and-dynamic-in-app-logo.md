---
id: TASK-406
title: Customizable primary and secondary accent colors and dynamic in-app logo
status: Done
assignee: []
created_date: '2026-12-30T04:47:53Z'
updated_date: '2026-12-30T13:27:03Z'
labels: []
dependencies: []
priority: medium
type: feature
ordinal: 330960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Unit C: replace the single #5865F2 accent setting with primary (#8B6CF6) and secondary (#F5A623) customizable accent colors, migrate untouched legacy #5865F2 stores while preserving custom picks, inline the in-app split-mem logo so it tracks both colors, apply roles consistently across themes, and keep WCAG AA/3:1 contrast clamping for all picks.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Primary (#8B6CF6) and secondary (#F5A623) pickers with individual Reset buttons and live preview that reverts on Settings close without saving
- [x] #2 Written role split doc (docs/design/accent-colors.md) covering primary, secondary, non-accent exclusions, previously-ignoring surfaces, older themes participation, and contrast clamping
- [x] #3 Pre-v2 stores holding #5865F2 upgrade to #8B6CF6 while custom pre-v2 picks and explicit v2 #5865F2 picks are preserved
- [x] #4 All 5 in-app logo sites (nav rail, splash, login/register, Instance Info, 404) render inline SVG tracking both colors; favicon, manifest, landing page, and /logo.svg directory icons stay static
- [x] #5 Contrast tests pass across all themes including Dark-Accent for default, custom, extreme, and near-identical primary/secondary pairs (4.5:1 text, 3:1 UI/logo)
- [x] #6 Draft PR with 1280x800 and 412x915 screenshots for defaults, custom pair, and awkward pair in BetMidrash and BetMidrash AMOLED awaiting owner approval
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Approved by owner (2026-12-30 08:03 EST) and merged via PR #555 (ba525787).
<!-- SECTION:NOTES:END -->
