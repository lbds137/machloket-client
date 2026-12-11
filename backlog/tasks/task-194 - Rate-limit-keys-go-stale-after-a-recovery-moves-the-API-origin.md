---
id: TASK-194
title: Rate-limit keys go stale after a recovery moves the API origin
status: Done
assignee: []
created_date: '2026-11-30T19:08:00Z'
updated_date: '2026-12-11T01:04:00Z'
labels:
  - bug
dependencies: []
priority: low
ordinal: 125920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found in PR #245 round-1 (worker observation, out of amendment scope): the message-send path keys waitRateLimit/armRateLimit on the sendUrl captured once per bubble; a bad-domain recovery that moves info.api (localuser.ts errorBackoff) leaves the resent bubble keying rate-limit bookkeeping on the OLD origin. Bookkeeping only - no credential exposure; the credential guard now judges the fresh URL (fixed in #245). Fix shape: key on the per-send local the #245 fix introduced, or re-read at wait/arm time. Red-first: a send-retry-after-recovery row asserting the rate-limit bucket follows the new origin.
<!-- SECTION:DESCRIPTION:END -->
