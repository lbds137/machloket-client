---
id: TASK-322
title: Pass /rules and /privacy through to the API server
status: Done
assignee: []
created_date: '2026-12-23T21:46:18Z'
updated_date: '2026-12-23T23:09:35Z'
labels: []
dependencies: []
priority: high
type: task
ordinal: 246960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Asked for by the server project, 2026-12-23; needed before 2027-01-11. The server will answer GET /rules and GET /privacy with plain HTML pages, and with a 404 until the texts are approved. At launch the terms link points at /rules on the app's own address.

From code reading, nothing run:
- Caddyfile: proxy exactly these two paths. The shared headers file is imported for the whole site, so its Content-Security-Policy would be added to the pages' own one; keep both paths out of that import. Showing our 404 page while the server answers 404 is fine.
- src/webpage/service.ts: the service worker answers the site's own GET requests except under /api/, so both paths must be let through (exact match, not a prefix), or a stale copy can show.
- The server's address has to come from the environment, like the Caddyfile's other settings.
<!-- SECTION:DESCRIPTION:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Merged in #435. Caddy hands GET /rules and /privacy to the server named by MACHLOKET_DEFAULT_INSTANCE_URL at build time; a build that names none answers 404. The server's 404 shows the client's 404 page. The service worker leaves both paths alone. Not checked: a real https server upstream.
<!-- SECTION:FINAL_SUMMARY:END -->
