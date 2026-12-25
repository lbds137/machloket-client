---
id: TASK-353
title: >-
  removeAni leaves unhandled AbortError rejections when an element detaches
  mid-animation
status: Done
assignee: []
created_date: '2026-12-25T02:54:03Z'
updated_date: '2026-12-25T04:59:34Z'
labels: []
dependencies: []
priority: low
type: bug
ordinal: 277960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found during the TASK-352 sweep (src/webpage/utils/utils.ts:4187). removeAni awaits Promise.all(ani.map((_) => _.finished)) without catching AbortError when the element or its stylesheet is detached mid-animation. Every caller is fire-and-forget, so an aborted animation surfaces as an unhandled rejection.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Closed 2026-12-25 in PR #464 (merged 742e5e4d): removeAni in src/webpage/utils/utils.ts now catches per-animation DOMException AbortError inside Promise.all, guards elm.remove() with a per-element WeakMap token + .removeElm check, and clears the fallback timer in finally; covered by 10 tests in src/webpage/utils/removeAni.test.ts. Recorded PR #464 review lows on TASK-350.
<!-- SECTION:NOTES:END -->
