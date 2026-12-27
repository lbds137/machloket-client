---
id: TASK-374
title: >-
  Cloud Vitest flake: Cannot connect to the server in 60 seconds
  (scrollerStop.test.ts)
status: Done
assignee: []
created_date: '2026-12-27T04:08:29Z'
updated_date: '2026-12-27T06:05:19Z'
labels:
  - testing
  - flake
dependencies: []
priority: low
ordinal: 298960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Observed in cloud-test run task364-d5191e1fb0-20261227T032954Z (head d5191e1fb0):

- Exact error: Error: Failed to run the test /home/cloudtest/cloud/repo/src/webpage/scrollerStop.test.ts. Caused by: Error: Cannot connect to the server in 60 seconds (BroadcastChannel.onReceived __vitest_browser__/orchestrator-DN2UN49N.js:383:31)
- 362/363 test files and 4613/4613 tests passed; suite-e2e.rc was rc=0.
- Passed cleanly on immediate rerun task364-r2-d5191e1fb0-20261227T034333Z on the exact same commit.
- Tracked separately from TASK-371 (Playwright WebKit IPC timeout) as a Vitest browser-mode orchestrator connection flake on cloud VMs.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-27: Fixed in PR #505 (2913c1e5). Shared root cause with TASK-71: root-scoped /service.js registered during parallel Vitest runs intercepted sibling iframe HTML (/?sessionId=...) via /index.html cache. Isolated service.test.ts and notificationHandler.test.ts into a later single-worker Vitest project (service-worker, groupOrder 1) via src/webpage/utils/vitestProjects.ts + vite.config.js.
<!-- SECTION:NOTES:END -->
