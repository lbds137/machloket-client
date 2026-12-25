---
id: TASK-162
title: 'Pending logout: cap retries for a host that never answers 2xx/401'
status: Done
assignee: []
created_date: '2026-11-25T21:10:00Z'
updated_date: '2026-12-25T19:25:46Z'
labels:
  - auth
dependencies: []
priority: low
ordinal: 93920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
PR #216 review: a pending logout stays until a 2xx or 401, so an API host gone for good (or always 403/5xx) is retried at every start and stays in cookieModeHosts forever. Add an attempt count or age per entry (store shape change: entry becomes {api, attempts, since}); after the cap, drop it with a console warning. Decide the cap (e.g. 10 starts or 30 days).
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Shipped in PR #498 (922caa91, 1538a51d).
<!-- SECTION:NOTES:END -->
