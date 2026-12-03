---
id: TASK-202
title: getBulkUsers per-Embed render re-runs the fold sweep
status: To Do
assignee: []
created_date: '2026-12-03T06:20:00Z'
labels: []
dependencies: []
priority: low
ordinal: 133920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
src/webpage/embed.ts:43 calls getBulkUsers() per Embed render; since slice 2 (PR #254) each call runs foldRekeyedRecords plus the twin scan over the whole store (linear in account count; no-op reads write nothing, warns dedupe per page). Caching the instance list at Embed construction is the own unit; PR #254 review round 2 (finding 4) noted the amplifier as cheap today and already tracked.
<!-- SECTION:DESCRIPTION:END -->
