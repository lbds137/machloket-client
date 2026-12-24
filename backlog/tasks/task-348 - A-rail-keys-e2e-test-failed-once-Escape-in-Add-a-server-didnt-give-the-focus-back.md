---
id: TASK-348
title: >-
  A rail-keys e2e test failed once: Escape in Add a server didn't give the focus
  back
status: To Do
assignee: []
created_date: '2026-12-24T13:32:26Z'
labels: []
dependencies: []
priority: low
type: bug
ordinal: 272960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Seen once, 2026-12-24, in a cloud suite run on 588e2c6c (e2e/rail-keys.spec.ts:109, the last assertion, line 141). The Add a server button was on the page but did not have the focus within 5 s of Escape. The run before it passed the same test on the same app code. Not reproduced: 20 plain runs and 40 with the processor slowed 4 to 14 times all passed. Ruled out by a focus log: a channel that loads slowly taking the focus late, as the message box takes it at once. Not known: whether the dialog closed at all, and what had the focus. If it comes back, get the failure's error-context.md from the run first (the cloud run does not keep it).
<!-- SECTION:DESCRIPTION:END -->
