---
id: TASK-14
title: 'U-sw2: service-worker storage growth'
status: Done
assignee: []
created_date: '2026-11-19T22:20:00Z'
updated_date: '2026-12-13T21:54:00Z'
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

PR #302 (https://github.com/lbds137/machloket-client/pull/302, merged 2026-12-13 as 4beea506 + a228b95d, head 940493be): keys CDN cache eviction/deletion by req.url with an O(1) in-memory LRU index rebuilt on worker start and pre-evicted before cache.put, measures readable sizes via Content-Length (ignoring encoded Content-Length in favor of streaming decoded measurement when Content-Encoding is set) with blob fallback, bypasses CDN cache for non-GET and Range requests, bounds opaque entries with a 64-entry quota-derived cap and QuotaExceededError backoff, deletes individual keys before caches.delete in clearCdnCache, serializes CDN cache/metadata ops with generation guards + event.waitUntil, batches /save writes, preserves valid cdn entries on missing /save, prunes evicted/orphan keys, and wires clearCdnCache on both MessagePort and self message handlers. Cloud-test green: sw-cdn-r2-940493be17-20261213T213411Z (300/300 files, 3118/3118 tests).
<!-- SECTION:NOTES:END -->
