---
id: TASK-33
title: Hostile-shape profile pack
status: Done
assignee: []
created_date: '2026-11-19T22:20:00Z'
updated_date: '2026-12-07T00:11:00Z'
labels:
  - deferred
dependencies: []
priority: medium
ordinal: 540
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
- A null mutual_guilds element crashes the profile IIFE (user.ts:1926; loop untouched by the guards unit).
- mutual_friends [null] twin (user.ts:1973) — fix together.
- Non-callable toString class: {"toString":0} throws at string coercion in server-string sinks (instance info, connection name/external_id/created_at, counts) — unconfirmed at runtime.
- avatar_decoration_data.asset non-string throws buildpfp for ANY user payload.
- userupdate copies wrong-typed fields onto a cached User (user.ts:1030-1050), so later buildpfp/createWidget throw (member list, message author, DM list) — fix at the type boundary (validate in userupdate / typeof asset check in buildpfp).
- instanceName non-string -> "undefined" title (localuser.ts:5141 — skip, don't refuse); instance-info non-string truthy tosPage/publicUrl/frontPage/correspondenceEmail draw "[object Object]" (~5142-5152).
Trigger: hostile-instance hardening pass / profile-shape sweep / next userupdate touch.
<!-- SECTION:DESCRIPTION:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Landed in PR #276 (7f5af3aa): hardened User.userupdate (USER_INTERNAL_KEYS + known-field type validation while keeping wire-only @me forwarding), buildpfp (avatar_decoration_data.asset), fullProfile/buildprofile (accent_color, badges, member pronouns/bio/joined_at, mutual_guilds nick, connected_accounts, User.getLink), netUtils (externalUrl/attachmentUrl), and localuser.ts (instance-info/instanceStats/connections) against wrong-typed values and hostile {toString: 0} objects, with unit regression pins.
<!-- SECTION:FINAL_SUMMARY:END -->
