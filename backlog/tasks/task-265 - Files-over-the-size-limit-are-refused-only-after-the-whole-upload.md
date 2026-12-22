---
id: TASK-265
title: Files over the size limit are refused only after the whole upload
status: Done
assignee: []
created_date: '2026-12-22T06:14:54Z'
updated_date: '2026-12-22T06:14:57Z'
labels: []
dependencies: []
priority: medium
ordinal: 194920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The composer took any file, so one over the instance's limit uploaded in full before the server refused it. The limit is published in /policies/instance/config (limits_message_maxAttachmentSize); the attachment count isn't, so it can't be checked here.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A pasted, dropped or picked file over the limit is left out and named, with the limit
- [x] #2 Files that fit in the same pick still join the draft
- [x] #3 A file exactly at the limit is taken, and an unknown limit refuses nothing
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
splitBySize (utils/attachmentLimit.ts) runs in the one attachFiles path that paste, drop and the Upload button now share. Pinned by e2e/attachment-limit.spec.ts and attachmentLimit.test.ts.
<!-- SECTION:FINAL_SUMMARY:END -->
