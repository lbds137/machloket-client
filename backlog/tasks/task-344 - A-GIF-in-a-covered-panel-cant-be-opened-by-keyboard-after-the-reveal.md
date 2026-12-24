---
id: TASK-344
title: A GIF in a covered panel can't be opened by keyboard after the reveal
status: Done
assignee: []
created_date: '2026-12-24T10:41:24Z'
updated_date: '2026-12-24T11:48:00Z'
labels:
  - accessibility
dependencies: []
priority: low
type: bug
ordinal: 268960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
With GIFs set to play on hover, createImg makes a GIF focusable only if nothing around it is (syncFocusability in src/webpage/utils/utils.ts). A spoilered container (src/webpage/interactions/compontents.ts) is focusable until it is revealed, and nothing checks again after that. Inferred from code reading (review of TASK-336); not run.
<!-- SECTION:DESCRIPTION:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Shipped in PR #453 (2962a02b).
<!-- SECTION:FINAL_SUMMARY:END -->
