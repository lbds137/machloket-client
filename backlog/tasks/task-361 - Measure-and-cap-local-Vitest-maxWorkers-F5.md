---
id: TASK-361
title: Measure and cap local Vitest maxWorkers (F5)
status: Deferred
assignee: []
created_date: '2026-12-26T20:54:16Z'
labels:
  - tooling
  - perf
dependencies: []
priority: low
type: chore
ordinal: 285960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Carried from TASK-58 (F5, verified open on main: no maxWorkers setting in vite.config.js).

- Measure before/after peak RSS and wall time for Vitest maxWorkers: 3 locally (est. peak RSS 2.3 GB -> ~1.2 GB inferred).

Resume trigger: when local full-suite Vitest runs resume or local Vitest RSS causes swap/OOM pressure.
<!-- SECTION:DESCRIPTION:END -->
