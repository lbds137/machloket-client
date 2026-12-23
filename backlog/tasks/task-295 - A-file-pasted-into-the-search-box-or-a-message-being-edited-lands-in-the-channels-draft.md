---
id: TASK-295
title: >-
  A file pasted into the search box or a message being edited lands in the
  channel's draft
status: Done
assignee: []
created_date: '2026-12-23T08:04:22Z'
updated_date: '2026-12-23T08:27:36Z'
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

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
A pasted file joins the draft when the caret is in the message box or in no text field, and never while a dialog, settings page or picture viewer is open (utils/pasteTarget.ts). Pasting with nothing focused still attaches, as before. The search box, the message editor and a forum's new-post box now paste the text that came with a file. Drops and locked composers are TASK-296.
<!-- SECTION:FINAL_SUMMARY:END -->
