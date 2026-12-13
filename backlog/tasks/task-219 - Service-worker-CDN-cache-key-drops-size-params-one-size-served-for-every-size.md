---
id: TASK-219
title: 'Service worker CDN cache key drops size params: one size served for every size'
status: Done
assignee: []
created_date: '2026-12-05T17:06:00Z'
updated_date: '2026-12-13T21:54:00Z'
labels:
  - sw
  - ui
dependencies: []
priority: low
ordinal: 150920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: cloud ultrareview 2026-12-05 (main 26903abe); code-read confirmed on main, not runtime-reproduced.

getFromCache/putInCache (service.ts ~92-110) set request.search = '' for rMap hosts, so ?size=32|96|160|256&keep_aspect_ratio&animated (CDNParams) all share one entry: whichever size was fetched first is served everywhere (tiny upscaled profile avatars, or 256px in the member list). Caching modes only (any mode but Unregistered). Fix: strip only ex/is/hm, keep the byte-changing params in the key; key swStorage the same way. Same SW-harness trigger as TASK-42 (EU-3 touches the same key).
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
PR #302 (https://github.com/lbds137/machloket-client/pull/302, merged 2026-12-13 as 4beea506 + a228b95d, head 940493be): cdnCacheKey strips only ephemeral signature params (ex, is, hm) and sorts remaining params so size/variant params stay distinct.
<!-- SECTION:NOTES:END -->
