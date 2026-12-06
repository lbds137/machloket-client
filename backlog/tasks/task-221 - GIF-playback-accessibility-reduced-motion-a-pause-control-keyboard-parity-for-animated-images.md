---
id: TASK-221
title: >-
  GIF playback accessibility: reduced motion, a pause control, keyboard parity
  for animated images
status: To Do
assignee: []
created_date: '2026-12-06T12:38:00Z'
updated_date: '2026-12-06T13:04:00Z'
labels:
  - a11y
  - embeds
dependencies: []
priority: medium
ordinal: 152920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found by the cross-family review of the TASK-214 fix (2026-12-06). Two gaps are shared by the existing animated-image path (createImg in utils/utils.ts) and the new gifv video (embed.ts applyGifPlayback):
(1) Motion: with Play GIFs = always, looping GIFs autoplay without consulting prefers-reduced-motion, and there is no per-GIF pause or stop (WCAG 2.2.2). The Play GIFs setting is the only stop mechanism today.
(2) Keyboard: with Play GIFs = on hover, an animated <img> (createImg) animates on mouseover/mouseleave only: no tabIndex and no focus/blur, so keyboard users never see it move. The gifv video plays on focus as well.
Also: the inset 2px --focus ring on .gifvEmbed has no contrast guarantee against arbitrary video frames (a backing halo would fix it).
Whether reduced motion should override an explicit always is a product call: Discord's reduced-motion setting is separate from GIF autoplay.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Decision recorded: does prefers-reduced-motion override Play GIFs = always
- [ ] #2 An animated image in hover mode also animates on keyboard focus
- [ ] #3 Focus ring on GIF media stays visible on any frame (halo or equivalent); seyag:accessibility run
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
From PR #264 claude-review: (a) in 'always' mode every gifv in loaded history keeps decoding while off screen — weigh an IntersectionObserver pause alongside the reduced-motion work (animated <img> GIFs already behave this way; video decode costs more on low-power devices). (b) 'hover' mode gives every GIF a tab stop (tabIndex 0); weigh the tab-stop count in a GIF-heavy channel when settling keyboard parity.

RULING (Lila 2026-12-06): OS prefers-reduced-motion makes 'Play GIFs: Always' behave as 'on hover' — GIFs stay still until hovered or focused. Applies to gifv videos and animated GIF images alike.
<!-- SECTION:NOTES:END -->
