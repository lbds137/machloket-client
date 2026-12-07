---
id: TASK-123
title: 'Channel overwrites: PR #204 review lows (type union, record sent type)'
status: Done
assignee: []
created_date: '2026-11-24T14:48:00Z'
updated_date: '2026-12-07T01:50:00Z'
labels:
  - cleanup
dependencies: []
priority: low
ordinal: 54920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
From the claude-review PASS on PR #204 (TASK-13), both low: (1) jsontypes.ts declares the overwrite's type as number and Channel.overwriteTypes is Map<string, number>; a 0 | 1 | 2 alias (OverwriteType) would let TypeScript check the contract (keep setOverwrites' runtime check: server JSON is untrusted). (2) updateRolePermissions doesn't record the type it sent for a NEW id in overwriteTypes (the permission_overwrites local insert is also still commented out); CHANNEL_UPDATE refreshes both and the fallback gives the same answer, so nothing is wrong today. If the local insert is ever re-enabled, record the type with it. Re-grep anchors at unit time.
<!-- SECTION:DESCRIPTION:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Merged in PR #279 (aad223b3, 2026-12-06). Exported OverwriteType = 0 | 1 | 2 in jsontypes.ts, typed channeljson.permission_overwrites, Channel.overwriteTypes, overwriteType(), and syncPermsToChildren() (retaining setOverwrites' runtime 0|1|2 guard for untrusted server JSON), and recorded overwriteTypes.set(id, type) on updateRolePermissions success with a red-first test.
<!-- SECTION:FINAL_SUMMARY:END -->
