---
id: TASK-230
title: >-
  Try vite configLoader native (import.meta.dirname) to unblock read-only
  checkouts
status: Done
assignee: []
created_date: '2026-12-10T18:57:00Z'
updated_date: '2026-12-25T11:56:10Z'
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

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Shipped in PR #490 (79e67e83): replaced all 25 __dirname uses in vite.config.js with import.meta.dirname and passed --configLoader native to build, dev, test, and Playwright preview commands.
<!-- SECTION:NOTES:END -->
