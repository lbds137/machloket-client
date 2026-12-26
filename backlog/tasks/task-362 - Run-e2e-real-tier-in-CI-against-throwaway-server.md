---
id: TASK-362
title: Run e2e-real tier in CI against throwaway server
status: Deferred
assignee: []
created_date: '2026-12-26T20:54:17Z'
labels:
  - ci
  - e2e-real
  - server-joint
dependencies: []
priority: medium
type: task
ordinal: 286960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Carried from TASK-137 item (c).

- Run e2e-real/ in CI against the server harness (the server repo is private; needs a CI-safe way to boot it). Joint with Machloket Server.

Resume trigger: once TASK-323 mock-contract drift is clean and a CI-safe mechanism exists to boot the private server repo.
<!-- SECTION:DESCRIPTION:END -->
