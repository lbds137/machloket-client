---
id: TASK-397
title: >-
  Cloud Vitest flake: utils/rekeyGuard.test.ts:552 unrelated rekey entry missing
  after await user.remove()
status: To Do
assignee: []
created_date: '2026-12-28T05:17:59Z'
labels:
  - testing
  - flake
dependencies: []
priority: low
type: bug
ordinal: 321960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Observed once in cloud run task394-b0f9891da6-20261228T043909Z (r2 green): utils/rekeyGuard.test.ts:552 ('remove() prunes entries naming the removed uid, from or to; unrelated ones survive') failed with expected undefined to match {at: 3, to: 'w@prune.testhttps://w.prune.test'}. Likely cross-file shared-origin localStorage.clear() during async user.remove() in concurrent Vitest browser workers.
<!-- SECTION:DESCRIPTION:END -->
