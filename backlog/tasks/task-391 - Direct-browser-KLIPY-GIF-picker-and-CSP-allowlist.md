---
id: TASK-391
title: Direct-browser KLIPY GIF picker and CSP allowlist
status: Done
assignee: []
created_date: '2026-12-27T18:56:31Z'
updated_date: '2026-12-27T23:11:25Z'
labels:
  - gif
  - csp
  - server-bounded
dependencies: []
priority: high
ordinal: 315960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Deferred trigger: promote to High/To Do once the server merges the signed-in KLIPY key route and sends its route and response shape (due before 2027-01-11 launch). Switch the GIF picker to query api.klipy.com directly (search, trending, categories) using the server-provided key; keep KLIPY order unfiltered and apart from other sources; label search box 'Search KLIPY'; auto-play gifv embeds hosted on static.klipy.com / static1.klipy.com / static2.klipy.com (keeping Load button for other sites); allow api.klipy.com and static/static1/static2.klipy.com in contentSecurityPolicy.ts; degrade cleanly to GIFs unavailable without a key or when KLIPY is down.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-27 (from Machloket Server, building now — still Deferred until merged): Route is GET /_spacebar/api/v1/integrations/gif/klipy (signed-in, returns { "api_key": "..." } with Cache-Control: no-store; 401 unauth; 404 when off/no key). Privacy: send NO customer_id, user, guild, or channel id to KLIPY (pin with request test), and do not call KLIPY share trigger. Server will answer KLIPY .gif chat links with embed type "image" (unchanged KLIPY url, no proxy_url), so client exempts static.klipy.com / static1.klipy.com / static2.klipy.com from mediaGate and allows them + api.klipy.com in CSP.

2026-12-27: Server PR #688 (TASK-591, TASK-602) merged; promoted to High/To Do. Confirmed details: GET /_spacebar/api/v1/integrations/gif/klipy (200 {api_key} no-store, 404 -> GIFs unavailable, 401 unauth); picker queries api.klipy.com directly (server /gifs returns 403 for KLIPY); chat embeds send KLIPY .gif URL as {url, type: 'image', thumbnail: {url}} with no width/height and proxy_url absent or equal to url; load directly from KLIPY url, never through /imageproxy (server returns 403 for klipy.com). Follow-up check for server once real search response is seen: verify all media addresses are under klipy.com.

2026-12-27: Merged via PR #532 (68d83b88). First cloud run green (task391-abf3b8d953-20261227T224923Z); claude-review Round 1 PASS (0M/10L + 1 test gap). Follow-up PR (with TASK-392) addresses the PR #532 review lows (instance-scoped KLIPY exemption, referrerPolicy no-referrer, non-KLIPY Trending tile test, in-flight abort test, and easy lows).
<!-- SECTION:NOTES:END -->
