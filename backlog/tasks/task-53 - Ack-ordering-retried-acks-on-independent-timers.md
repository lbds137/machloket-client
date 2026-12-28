---
id: TASK-53
title: 'Ack ordering: retried acks on independent timers'
status: Deferred
assignee: []
created_date: '2026-11-19T22:20:00Z'
updated_date: '2026-12-28T14:36:12Z'
labels:
  - probe-first
  - deferred
dependencies: []
priority: low
ordinal: 740
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Deferred on 12-28 (Lila). Trigger: read-marker regression report or server monotonicity ruling.

Retried acks/sends on independent timers can land out of order (an ack regressing the read marker if the server is not monotonic). Probe first: ack an older id after a newer one, re-read the read-state. Trigger: a read-marker-regression report, or the server session confirming acks are not monotonic.
<!-- SECTION:DESCRIPTION:END -->
