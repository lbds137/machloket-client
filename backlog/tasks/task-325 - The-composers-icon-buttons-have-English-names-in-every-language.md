---
id: TASK-325
title: The composer's icon buttons have English names in every language
status: To Do
assignee: []
created_date: '2026-12-23T21:46:31Z'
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
