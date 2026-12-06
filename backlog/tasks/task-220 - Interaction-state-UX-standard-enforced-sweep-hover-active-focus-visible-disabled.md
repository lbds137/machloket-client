---
id: TASK-220
title: >-
  Interaction-state UX standard + enforced sweep
  (hover/active/focus-visible/disabled)
status: To Do
assignee: []
created_date: '2026-12-06T09:45:00Z'
labels:
  - ux
  - a11y
dependencies: []
priority: medium
ordinal: 151920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Lila 12-05 (via Deck): the composer icons react to hover inconsistently, which is emblematic of having no enforceable UX standard. User-visible, so filed at medium or above.

Seed finding (verified 2026-12-06 in src/webpage/public/style.css): four composer icons have four different hover behaviours. .svg-upload:hover rotates 45deg; #stickerTB:hover translateY(2px); #emojiTB:hover background #ffd700 (colour-only signal); #gifTB:hover scale(0.8). :active differs too (gif has none).

Scale: style.css has 99 lines with :hover against 5 with :focus-visible (GNU grep -c; it is the only CSS file under src/webpage with :hover). Keyboard users get almost no equivalent of the hover feedback.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 One written standard for hover / active / focus-visible / disabled per control class (icon button, text button, list row, ...), implemented as shared classes or tokens
- [ ] #2 Every :hover rule swept onto the standard, with :focus-visible parity in the same sweep (not a follow-up)
- [ ] #3 An enforcing check (stylelint rule or probe) fails new rules that drift from the standard
- [ ] #4 seyag:accessibility run: no colour-only state signal, AA in both themes
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Consider whether the standard is generic enough for a seyag skill (seyag is public: mechanisms only). Seed: docs/local/ux-standard-seed-2026-12-05.md.
<!-- SECTION:NOTES:END -->
