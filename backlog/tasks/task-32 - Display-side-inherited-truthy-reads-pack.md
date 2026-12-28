---
id: TASK-32
title: Display-side inherited/truthy reads pack
status: Deferred
assignee: []
created_date: '2026-11-19T22:20:00Z'
updated_date: '2026-12-28T14:36:25Z'
labels:
  - deferred
dependencies: []
priority: low
ordinal: 530
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Deferred on 12-28 (Lila). Trigger: next touch of channel.ts/guild.ts/user.ts/localuser.ts.

(a) `src/webpage/channel.ts:761` {0:"text",...}[this.type] — hostile type "toString" resolves the inherited function -> wrong select default.
(b) perminfo.channels/guilds[this.id] (channel.ts:984, guild.ts:1986) and configs[this.id] (user.ts:1402): server-id indexing a locally-built map leaks an inherited member into display info.
(c) Truthy server booleans gating UI: !!con.visibility renders the string "false" as checked (localuser.ts:4313; the PATCH sends a real boolean); welcomeScreen?.enabled truthy-gates the dialog (guild.ts:695/1346); mfa_enabled unguarded from READY (localuser.ts:479).
(d) Embed icon_url/proxy_url passed to new URL (embed.ts:145-146/224/236): a truthy non-string rejects unhandled and the image silently never appears.
Trigger: next touch of each site.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Ultrareview 2026-12-05 (main 26903abe), code-read confirmed: one more site: embed.ts ~304, generateImage's GIF-favourite star runs new URL(pic.url) unguarded inside isAnimated().then; an animated image embed with only proxy_url (or a relative url) rejects unhandled.
<!-- SECTION:NOTES:END -->
