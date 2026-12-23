---
id: TASK-290
title: service.test opaque probe can run out of light draws
status: To Do
assignee: []
created_date: '2026-12-23T03:49:07Z'
labels:
  - testing
dependencies: []
priority: low
ordinal: 214960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
CI unit job on PR #405, first attempt (run 51240244503), 2026-12-22: 'startup CDN eviction bounds opaque CDN entries' failed because fetchLightOpaque in src/webpage/service.test.ts drew 40 opaque responses and none cost 3 MB or less. The same tree passed on the cloud. If the padding is uniform to 14.8 MB, as its comment measured, that is about 1 in 7500 per probe, so either bad luck or a different spread on that runner (not known which).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The spread of opaque padding on the CI runner is measured or the failing log's draws are compared with it
- [ ] #2 A run of heavy draws no longer fails the test by itself
<!-- AC:END -->
