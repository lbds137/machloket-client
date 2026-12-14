---
id: TASK-220
title: >-
  Interaction-state UX standard + enforced sweep
  (hover/active/focus-visible/disabled)
status: Done
assignee: []
created_date: '2026-12-06T09:45:00Z'
updated_date: '2026-12-14T15:01:00Z'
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
- [x] #1 One written standard for hover / active / focus-visible / disabled per control class (icon button, text button, list row, ...), implemented as shared classes or tokens
- [x] #2 Every :hover rule swept onto the standard, with :focus-visible parity in the same sweep (not a follow-up)
- [x] #3 An enforcing check (stylelint rule or probe) fails new rules that drift from the standard
- [x] #4 seyag:accessibility run: no colour-only state signal, AA in both themes
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Consider whether the standard is generic enough for a seyag skill (seyag is public: mechanisms only). Seed: docs/local/ux-standard-seed-2026-12-05.md.

Landed in PR #324 (merge commit fca77d81, 2026-12-14). Written standard in docs/design/interaction-states.md (repo-local; general CSSOM probe pattern reusable), shared tokens in themes.css, full :hover -> :focus-visible/:has(:focus-visible) sweep + composer <button class='composerIconBtn'> upgrade in app.html/style.css/channel.ts/contextmenu.ts, enforcing Vitest probe in src/webpage/interactionStates.test.ts + live Playwright e2e spec in e2e/composer-interaction.spec.ts, seyag:accessibility AA + Brettel/Viénot CVD verified across all 6 themes and all 10 Dark-Accent accents. Folded carried low #271. 7 claude-review PASS lows recorded in docs/local/carried-lows.md.
<!-- SECTION:NOTES:END -->
