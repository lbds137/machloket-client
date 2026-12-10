---
id: TASK-230
title: >-
  Try vite configLoader native (import.meta.dirname) to unblock read-only
  checkouts
status: To Do
assignee: []
created_date: '2026-12-10T18:57:00Z'
labels:
  - runner-env
dependencies: []
priority: low
ordinal: 161920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Unverified idea (12-10, from the mc-218-canary post-mortem): vite.config.js uses __dirname (line ~28), which forces the bundle-and-load config path that writes node_modules/.vite-temp/ — an EROFS crash inside gemma-runner's read-only verify checkout (and any RO deployment). Switching to import.meta.dirname may let configLoader:'native' load without the temp write. Needs its own gated PR; verify the native loader accepts the rest of the config first.
<!-- SECTION:DESCRIPTION:END -->
