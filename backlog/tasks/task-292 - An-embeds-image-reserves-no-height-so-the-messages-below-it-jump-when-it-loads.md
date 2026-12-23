---
id: TASK-292
title: >-
  An embed's image reserves no height, so the messages below it jump when it
  loads
status: Done
assignee: []
created_date: '2026-12-23T06:21:44Z'
updated_date: '2026-12-23T07:43:46Z'
labels: []
dependencies: []
priority: low
type: bug
ordinal: 216960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
src/webpage/embed.ts, the embed image with class bigembedimg: a scaled height (thumbH) is computed from the thumbnail size, but only the width is set on the image. The row is short until the image arrives, then grows (280 px to 666 px for the video poster in the e2e fixture), and everything below it moves. TASK-291 keeps the reader in place; this is the layout shift itself. An aspect-ratio from the thumbnail size would reserve the room, as the video player beside it already does.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The image takes its final height before it loads, when the thumbnail's size is known
- [ ] #2 A narrow screen still scales the image without distorting it
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Shipped in PR #411: an embed's image holds its room before it loads, and a jump to a message is no longer cut short.
<!-- SECTION:FINAL_SUMMARY:END -->
