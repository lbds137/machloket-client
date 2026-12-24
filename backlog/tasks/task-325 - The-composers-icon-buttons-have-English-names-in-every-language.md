---
id: TASK-325
title: The composer's icon buttons have English names in every language
status: Done
assignee: []
created_date: '2026-12-23T21:46:31Z'
updated_date: '2026-12-24T08:43:26Z'
labels: []
dependencies: []
priority: low
type: bug
ordinal: 249960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
app.html gives the upload, GIF, sticker and emoji buttons a fixed English aria-label, so a screen reader reads English in every language. Since PR #434 an i18n-label attribute names a button from the translations (I18n.translatePage); use it here.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Merged in #448 (d6be23e5). The phone's send button is TASK-340.
<!-- SECTION:NOTES:END -->
