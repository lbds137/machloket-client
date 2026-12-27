---
id: TASK-27
title: Attachment-option native file-picker check (owner phone)
status: To Do
assignee: []
created_date: '2026-11-19T22:20:00Z'
updated_date: '2026-12-27T14:20:56Z'
labels:
  - parity
  - owner-input
dependencies: []
priority: medium
ordinal: 460
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Human-only check on a real phone (installed PWA): invoke a bot slash command with an attachment option, tap the file field, and confirm Android's native file picker opens and attaches the chosen file cleanly. (Client wire flow pinned in e2e/slash-command-attachment.spec.ts in PR #518; real-server bot exercise split to TASK-384.)
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Needs Lila (action): phone check of the native file picker in the PWA (after the live bot run).

2026-12-27: Split real-server live bot exercise into TASK-384 after client wire flow was pinned in PR #518; this card holds only the owner's real-phone native file-picker step.
<!-- SECTION:NOTES:END -->
