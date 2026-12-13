---
id: TASK-14
title: 'U-sw2: service-worker storage growth'
status: In Progress
assignee: []
created_date: '2026-11-19T22:20:00Z'
updated_date: '2026-12-13T21:00:00Z'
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

PR #302 (https://github.com/lbds137/machloket-client/pull/302, branch fix/sw-cdn-cache-and-port-refresh, commit 35d27aa9): keys CDN cache pruning/deletion by req.url, measures sizes via Content-Length with blob fallback, bounds opaque entries to 32, serializes CDN cache/metadata ops with generation guards + event.waitUntil, batches /save writes, preserves valid cdn entries on missing /save, prunes evicted/orphan keys, and wires clearCdnCache on both MessagePort and self message handlers. Cloud-test green: sw-cdn-port-35d27aa9f0-20261213T204528Z (300/300 files, 3111/3111 tests).
<!-- SECTION:NOTES:END -->
