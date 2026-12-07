---
id: TASK-62
title: Role/permission save riders
status: Done
assignee: []
created_date: '2026-11-19T22:21:00Z'
updated_date: '2026-12-07T01:50:00Z'
labels:
  - deferred
dependencies: []
priority: medium
ordinal: 850
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
(a) "Sync permissions": Promise.all resolves on HTTP errors and the success dialog shows unconditionally — a fully-refused sync reports success (channel.ts ~688-700).
(b) Context-menu role creation ignores the POST's response — a refused create shows nothing (role.ts ~709-717).
(c) After a refused save the toggles still show the refused bits until the role is reopened (optional polish).
(d) guild.ts ~460 role-members list: Promise.all over Member.new — one refused member rejects the whole list.
Trigger: next permissions/role UI touch.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-11-24 triage: (a) is shipped - syncPermsToChildren reports the first refusal via showRefusal (src/webpage/channel.ts:2547). (b)-(d) not re-checked.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Merged in PR #279 (aad223b3, 2026-12-06). Verified (a) syncPermsToChildren refusal dialog (channel.ts + syncPerms.test.ts), (b) + role-create refusal dialog (role.ts; added regression pin in permissionSave.test.ts), and (c) refused permission save toggle revert (role.ts + permissionSave.test.ts) already shipped; fixed (d) Guild.findAdmin Promise.all over Member.new and swept siblings (Guild.searchMembers and Channel.getOverwrites) with per-item try/catch isolation, Promise.allSettled user prefetch, and red-first regression tests.
<!-- SECTION:FINAL_SUMMARY:END -->
