---
id: TASK-215
title: >-
  Service worker: rMap keeps a closed tab's port, so CDN URL refresh goes to a
  dead port
status: Done
assignee: []
created_date: '2026-12-05T17:06:00Z'
updated_date: '2026-12-13T21:54:00Z'
labels:
  - sw
dependencies: []
priority: medium
ordinal: 146920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: cloud ultrareview 2026-12-05 (main 26903abe); code-read confirmed on main, not runtime-reproduced.

service.ts canRefresh (~531) sets rMap[host] = the last tab's port; the close message handler (~491) and port close listener (~545) only ports.delete(port). After the tab that registered last closes, every expired signed CDN URL in the remaining tabs is posted to the dead port: a 5 s wait, then a fetch with the expired signature (broken image). promURLMap (~353) also keeps one resolver per URL whose 5 s timeout won the race, for the life of the worker. Fix: on port close, re-point or delete every rMap entry naming that port and drop its pending resolvers; delete the promURLMap entry on timeout. Shares the SW-harness trigger with TASK-42/TASK-14.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
PR #302 (https://github.com/lbds137/machloket-client/pull/302, merged 2026-12-13 as 4beea506 + a228b95d, head 940493be): tracks live canRefresh ports per host in Set<MessagePort>, removes closed/errored ports from rMap and promURLMap, fails over in-flight refreshes on port close or 1.5 s silent hang (within 5 s budget), and coalesces concurrent identical refreshes. Note: immediate rMap cleanup relies on the "close" message / MessagePort "close" event (Chromium); browsers without MessagePort "close" recover via the 1.5 s per-port fallback timeout.
<!-- SECTION:NOTES:END -->
