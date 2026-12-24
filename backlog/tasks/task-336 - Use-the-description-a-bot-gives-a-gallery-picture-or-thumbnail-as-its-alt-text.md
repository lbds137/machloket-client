---
id: TASK-336
title: Use the description a bot gives a gallery picture or thumbnail as its alt text
status: Done
assignee: []
created_date: '2026-12-24T07:21:00Z'
updated_date: '2026-12-24T11:02:55Z'
labels:
  - accessibility
dependencies: []
priority: medium
ordinal: 260960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
MediaGallery (src/webpage/interactions/compontents.ts) reads each item's description and never uses it, and Thumbnail does not read it. The pictures have no alt attribute, so a screen reader gets nothing. Seen while drawing TASK-314 in a browser: alt was null on all of them. Pass it to File/createImg as alt text, and use it as the label of the button the picture becomes; Discord also shows it as the tooltip (unverified).
<!-- SECTION:DESCRIPTION:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Shipped in PR #452 (3d48f332).
<!-- SECTION:FINAL_SUMMARY:END -->
