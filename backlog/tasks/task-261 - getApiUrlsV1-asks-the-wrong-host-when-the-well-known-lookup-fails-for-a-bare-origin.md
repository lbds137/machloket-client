---
id: TASK-261
title: >-
  getApiUrlsV1 asks the wrong host when the well-known lookup fails for a bare
  origin
status: Done
assignee: []
created_date: '2026-12-22T03:12:00Z'
updated_date: '2026-12-22T12:39:39Z'
labels:
  - bug
dependencies: []
priority: low
ordinal: 191920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Read in the code, not reproduced against a server (2026-12-21, found by the review of the Playwright 1.66 change). In src/webpage/utils/utils.ts, getApiUrlsV1 falls back to the typed address as `api` when /.well-known/spacebar fails, then builds `${api}${url.pathname.includes("api") ? "" : "api"}/policies/instance/domains`. Trailing slashes were trimmed, so https://host.example becomes https://host.exampleapi/policies/instance/domains: a different hostname. The v1 fallback therefore cannot work for a typed origin without a path. The hang test in apiUrlsV1.test.ts only checks that some URL includes /policies/instance/domains, so it passes anyway.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A failing test first: with the well-known refused, the second request for https://host.example goes to https://host.example/api/policies/instance/domains
- [x] #2 An address whose path already includes api keeps its URL unchanged
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
The v1 domains request now joins /api with its slash, for a typed address and for a well-known api answer without a path (the same bad join). Tests assert the exact URLs, each seen failing on the wrong host first; the api-path case was already right and is pinned. Not run against a live v1-only server.
<!-- SECTION:FINAL_SUMMARY:END -->
