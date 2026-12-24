---
id: TASK-343
title: The picture viewer shows a covered picture when you step to it
status: Done
assignee: []
created_date: '2026-12-24T10:41:23Z'
updated_date: '2026-12-24T11:47:59Z'
labels: []
dependencies: []
priority: medium
type: bug
ordinal: 267960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Open an uncovered picture, then press the right arrow: a spoilered picture beside it shows with no cover. The viewer (src/webpage/disimg.ts) lists every picture of the message or gallery and draws each with File.getHTML(false, true), where full screen counts as revealed (src/webpage/file.ts). A gallery item's own spoiler flag never reaches the viewer, so it shows even when the setting is to block spoilers. Leave out pictures still covered or blocked, or cover them in the viewer. From code reading (review of TASK-336); not run.
<!-- SECTION:DESCRIPTION:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Shipped in PR #453 (2962a02b).
<!-- SECTION:FINAL_SUMMARY:END -->
