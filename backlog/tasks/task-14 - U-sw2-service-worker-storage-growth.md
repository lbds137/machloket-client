---
id: TASK-14
title: 'U-sw2: service-worker storage growth'
status: To Do
assignee: []
created_date: '2026-11-19T22:20:00Z'
updated_date: '2026-12-05T17:06:00Z'
labels:
  - sw
dependencies: []
priority: medium
ordinal: 260
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
P6 MED perf/growth (inherited): `src/webpage/service.ts` — swStorage URL map unbounded, re-stringified + cache.put per CDN hit (:93-109, :64-67); cacheSize clones every blob at start (:45-85); clearCdnCache leaves keys (:447). Fix: debounce save, delete keys on evict/clear, size via Content-Length. Shares the SW-harness trigger with the other service.ts units.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Ultrareview 2026-12-05 (main 26903abe), code-read confirmed: the 100 MB cap does not work. pruneCdnCache/cacheSize (service.ts ~60-85) rank and delete by res.url (query string kept; '' for opaque responses), but entries and swStorage timestamps are keyed by the query-less request URL: c.delete matches nothing, pathToTime returns 0 for all (oldest-first order lost), opaque entries size 0. Fix: key size/time/delete on c.keys() req.url; bound opaque entries by count.
<!-- SECTION:NOTES:END -->
