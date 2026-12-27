---
id: TASK-383
title: e2e/narrow-desktop.spec.ts:196 WebKit Tab walk misses channelname after Escape
status: To Do
assignee: []
created_date: '2026-12-27T09:06:31Z'
labels:
  - tests
dependencies: []
priority: low
ordinal: 307960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
1st sighting on PR #513 CI run 52083385412 (2026-12-27) on [webkit-phone] e2e/narrow-desktop.spec.ts:171 ('Tab does not stop at what a view covers'): after pressing Escape to close the search view (line 195), stops() returned ['typebox'] instead of ['channelname', 'typebox'] (line 196). Likely race between Escape closing searchView / uncovering the header and the faster batched Tab walk from TASK-371. Rerun passed.
<!-- SECTION:DESCRIPTION:END -->
