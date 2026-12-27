---
id: TASK-391
title: Direct-browser KLIPY GIF picker and CSP allowlist
status: Deferred
assignee: []
created_date: '2026-12-27T18:56:31Z'
updated_date: '2026-12-27T20:10:36Z'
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

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-27 (from Machloket Server, building now — still Deferred until merged): Route is GET /_spacebar/api/v1/integrations/gif/klipy (signed-in, returns { "api_key": "..." } with Cache-Control: no-store; 401 unauth; 404 when off/no key). Privacy: send NO customer_id, user, guild, or channel id to KLIPY (pin with request test), and do not call KLIPY share trigger. Server will answer KLIPY .gif chat links with embed type "image" (unchanged KLIPY url, no proxy_url), so client exempts static.klipy.com / static1.klipy.com / static2.klipy.com from mediaGate and allows them + api.klipy.com in CSP.
<!-- SECTION:NOTES:END -->
