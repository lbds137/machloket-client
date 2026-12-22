---
id: TASK-266
title: Someone else's emoji or sticker change cuts off your own edit
status: Done
assignee: []
created_date: '2026-12-22T06:21:37Z'
updated_date: '2026-12-22T06:21:37Z'
labels: []
dependencies: []
priority: low
ordinal: 194930
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
In Server Settings, any emoji or sticker event redrew the page: an emoji being renamed was saved half-typed, and an open sticker form closed and lost what was typed.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 An open emoji rename survives other emoji changes, and the grid catches up when it ends
- [x] #2 An open sticker form survives other stickers' changes, and closes when that sticker is changed or deleted elsewhere
- [x] #3 Saving a sticker still closes its form, showing the saved values
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
onEmojiUpdate and onStickerUpdate in guild.ts hold back while an edit is open; the sticker form now closes on its own save instead of relying on the event. Pinned by expressionEdits.test.ts.
<!-- SECTION:FINAL_SUMMARY:END -->
