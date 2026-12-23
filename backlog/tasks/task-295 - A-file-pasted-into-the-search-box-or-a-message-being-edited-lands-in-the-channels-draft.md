---
id: TASK-295
title: >-
  A file pasted into the search box or a message being edited lands in the
  channel's draft
status: To Do
assignee: []
created_date: '2026-12-23T08:04:22Z'
labels:
  - bug
dependencies: []
priority: medium
ordinal: 219960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The page's paste handler (src/webpage/index.ts) takes pasted files for the message box. Since PR 412 it leaves inputs and textareas alone, but the main search box and the inline message editor are contenteditable, so a file pasted there is still attached to the open channel's draft. The comment on the guard wrongly says a search box is covered. Act only when the paste is meant for the composer, after deciding what a paste with nothing focused should do.
<!-- SECTION:DESCRIPTION:END -->
