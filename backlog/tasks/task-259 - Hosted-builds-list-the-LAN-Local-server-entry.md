---
id: TASK-259
title: Hosted builds list the LAN "Local server" entry
status: To Do
assignee: []
created_date: '2026-12-22T01:17:00Z'
labels: []
dependencies: []
priority: medium
ordinal: 189920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
A build served from a public address still lists "Local server: A Spacebar server on this machine, reachable from the LAN" (http://{hostname}:3001, src/webpage/public/instances.json) on the home page. Seen 2026-12-21 on the first hosted dev build. MACHLOKET_DEFAULT_INSTANCE_URL only puts the deployment's own server first (mergeInstanceLists in src/webpage/utils/instanceOverlay.ts); it does not drop this entry. Fix before launch.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A build with MACHLOKET_DEFAULT_INSTANCE_URL set does not list the {hostname} entry
- [ ] #2 A local build without it still lists the entry
<!-- AC:END -->
