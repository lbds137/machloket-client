---
id: TASK-21
title: 'S4: content controls wiring'
status: Done
assignee: []
created_date: '2026-11-19T22:20:00Z'
updated_date: '2026-12-07T00:40:00Z'
labels:
  - settings
dependencies: []
priority: medium
ordinal: 400
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Wire the settings spoiler/NSFW selects (shipped with the S2 restructure) to enforcement. Scout: `src/webpage/file.ts` SPOILER_ prefix + reveal path; `src/webpage/channel.ts:4154` nsfwGated — both outside S3's blast radius. Standing settings deferrals: font-scale (own unit), Advanced leaf, Shortcuts leaf.
<!-- SECTION:DESCRIPTION:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Already landed in e1ac32a0 (2026-10-26): wired spoilerAction/nsfwAction Show/Blur/Block enforcement in file.ts, compontents.ts, channel.ts, and sensitiveContent.ts with unit tests and e2e/settings-content-controls.spec.ts.
<!-- SECTION:FINAL_SUMMARY:END -->
