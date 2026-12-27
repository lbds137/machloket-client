---
id: TASK-372
title: Tab discard (freeze) loses session-only accounts on pages other than /channels
status: To Do
assignee: []
created_date: '2026-12-27T04:07:09Z'
labels:
  - accounts
dependencies: []
priority: low
ordinal: 296960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
From PR #499 (TASK-130) review note: browsers discard/freeze background tabs without running pagehide-style unload recovery on pages other than /channels, which drops in-memory session-only accounts on those pages. Tracked here as a Low follow-up.
<!-- SECTION:DESCRIPTION:END -->
