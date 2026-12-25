---
id: TASK-353
title: >-
  removeAni leaves unhandled AbortError rejections when an element detaches
  mid-animation
status: To Do
assignee: []
created_date: '2026-12-25T02:54:03Z'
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
