---
id: TASK-391
title: Direct-browser KLIPY GIF picker and CSP allowlist
status: Deferred
assignee: []
created_date: '2026-12-27T18:56:31Z'
labels:
  - gif
  - csp
  - server-bounded
dependencies: []
priority: medium
ordinal: 315960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Deferred trigger: promote to High/To Do once the server merges the signed-in KLIPY key route and sends its route and response shape (due before 2027-01-11 launch). Switch the GIF picker to query api.klipy.com directly (search, trending, categories) using the server-provided key; keep KLIPY order unfiltered and apart from other sources; label search box 'Search KLIPY'; auto-play gifv embeds hosted on static.klipy.com / static1.klipy.com / static2.klipy.com (keeping Load button for other sites); allow api.klipy.com and static/static1/static2.klipy.com in contentSecurityPolicy.ts; degrade cleanly to GIFs unavailable without a key or when KLIPY is down.
<!-- SECTION:DESCRIPTION:END -->
