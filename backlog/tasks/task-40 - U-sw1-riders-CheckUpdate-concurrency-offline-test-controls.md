---
id: TASK-40
title: 'U-sw1 riders: CheckUpdate concurrency + offline test controls'
status: To Do
assignee: []
created_date: '2026-11-19T22:20:00Z'
updated_date: '2026-12-14T03:41:00Z'
labels:
  - sw
  - deferred
dependencies: []
priority: low
ordinal: 610
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
(a) A port CheckUpdate clears checkedrecently and can start a second concurrent check while a getfile-driven one is mid-download — share one in-flight promise in checkCache. Trigger: next checkCache/CheckUpdate touch.
(b) Offline-window/registerSuccess/fallback tests need a same-origin network-failure control (the middleware would need a generic path override — production edit is its own decision).
(c) Pins owed: marker-after-download ordering + no-ports tryToClose (need a hanging-/files.json control) — fold into the next service.test.ts touch.
(d) Cosmetic: the buildRevisionPlugin transform returns no sourcemap (rollup warning) — fix only if it gets noisy.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Partial: (a) CheckUpdate / checkCache concurrency coalescing (`inFlightCheck`) landed in PR #310 (merged 2026-12-13 as `25858302`, head `5e57cabd`); (b), (c), and (d) remain open.
<!-- SECTION:NOTES:END -->
