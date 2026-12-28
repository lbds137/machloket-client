---
id: TASK-49
title: Embed media proxy re-probe (server half)
status: Deferred
assignee: []
created_date: '2026-11-19T22:20:00Z'
updated_date: '2026-12-28T14:35:51Z'
labels:
  - probe-first
  - server-bounded
dependencies: []
priority: low
ordinal: 700
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Deferred on 12-28 (Lila). Trigger: machloket-server deploy notice for proxy_url/proxy_icon_url.

Client half shipped (prefer proxy_url when present + drop the double fetch). Server half: the machloket-server session accepted filling proxy_url/proxy_icon_url for user/webhook/bot embeds with outbound-fetch guards. Re-probe a live instance (POST a rich embed, read the proxy fields, delete) once it deploys, then disposition this.
<!-- SECTION:DESCRIPTION:END -->
