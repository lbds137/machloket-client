---
id: TASK-235
title: >-
  Harden remaining unguarded server-data BigInt parses against malformed
  ids/bitfields
status: Done
assignee: []
created_date: '2026-12-13T15:37:00Z'
updated_date: '2026-12-22T06:50:48Z'
labels: []
dependencies: []
priority: low
type: task
ordinal: 166920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Sweep from TASK-232 (PR #301). Verified unguarded BigInt() parses on server-supplied ids/bitfields (anchors as of main 0096da2a; re-grep at unit time): src/webpage/guild.ts:239 (ban.user.id default avatar), src/webpage/oauth2/auth.ts:184 (json.bot.id default avatar; plus new Permissions(permstr) at :192), src/webpage/webhooks.ts:148 (hook.id default avatar), src/webpage/message.ts:1751 (welcome message index), src/webpage/role.ts:107 and :150 (role permissions and Role.compare tie-break), src/webpage/permissions.ts:10-11, src/webpage/rights.ts:10 and :14, and src/webpage/snowflake.ts:11 and :26. (Already guarded: channel.ts:223/:3620, guild.ts:3026-3030; user.ts:1365 already carried from PR #276.) Crash/display-class hardening.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Fixed: ban and webhook rows, the bot invite page, role permissions, the equal-position role tie-break, Rights.isSameAs and the welcome message pick. The default avatar sum had five copies; they share SnowFlake.defaultAvatarIndex. Already guarded when checked: the Permissions constructor, Rights.update, SnowFlake.compareIds. SnowFlake.stringToUnixTime still throws on a malformed id, with a message naming it, on purpose; its callers were not swept beyond the webhook row.
<!-- SECTION:NOTES:END -->
