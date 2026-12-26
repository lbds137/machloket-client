---
id: TASK-360
title: De-race conditional send in e2e-real api-auth-probes test 3
status: Deferred
assignee: []
created_date: '2026-12-26T20:54:15Z'
labels:
  - review-lows
  - e2e-real
dependencies: []
priority: low
type: chore
ordinal: 284960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Carried from TASK-250 (PR #313(2), verified open on main: no Promise.race in e2e-real/api-auth-probes.spec.ts).

- De-race the conditional send in test 3 (Promise.race the /login URL wait vs the send, or omit the send if the gateway close reliably routes).

Resume trigger: next scheduled local e2e-real run against a throwaway server.
<!-- SECTION:DESCRIPTION:END -->
