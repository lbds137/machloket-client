---
id: TASK-206
title: rekeyStoredUsers' collision drop records no orphaned cookie
status: In Progress
assignee:
  - machloket-client
created_date: '2026-12-03T18:07:00Z'
updated_date: '2026-12-04T08:09:26Z'
labels:
  - store
dependencies: []
priority: low
ordinal: 137920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
fable slice-5 review finding 7 (docs/local/review-slice5.log): rekeyStoredUsers' collision last-wins drop (the dev-settings clear-wellknowns path, utils.ts) discards a record that may hold a cookie slot with no addPendingLogout recording — the D6 orphan-recording class, outside D6's named sites. Dev-button only, warned, a reload follows (the reviewer's severity: nit). If the pass is ever reused beyond the dev button, extend the D6 recording there. Filed 12-03.
<!-- SECTION:DESCRIPTION:END -->
