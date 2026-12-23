---
id: TASK-296
title: >-
  Files dropped over a dialog, or given to a locked composer, still join the
  draft
status: Done
assignee: []
created_date: '2026-12-23T08:19:43Z'
updated_date: '2026-12-23T09:16:32Z'
labels:
  - bug
dependencies: []
priority: medium
ordinal: 220960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
From code reading in TASK-295, not reproduced yet. src/webpage/index.ts: the document drop handler attaches every dropped file to the open channel's draft, also while a dialog or settings page covers the chat, and it takes the drop away from a dialog's own file field. Separately, attachFiles never asks whether the composer is locked (no permission to send, a forum, an NSFW gate), so a paste or a drop there puts files in a draft that can't be sent. Paste already asks pasteIsForComposer (utils/pasteTarget.ts); drops need the same question, and the gimmefile overlay should only show when a drop would be taken.
<!-- SECTION:DESCRIPTION:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Reproduced with real file drags, then fixed. A dropped file joins the draft only when the open channel takes one, its chat is showing, no command is being filled in and nothing covers the chat; refused drops are still cancelled, so the browser never opens the file. File fields in dialogs and commands take their own drops. Server, channel and role rows ignore drags that aren't theirs. Paste and the upload button ask the same question about the channel. Typing with the chat focused goes to the message box unless it is locked. Pinned by e2e/composer-drop-target.spec.ts.
<!-- SECTION:FINAL_SUMMARY:END -->
