---
id: TASK-301
title: 'e2e: the account switcher closed before its row could be clicked, once'
status: To Do
assignee: []
created_date: '2026-12-23T11:16:00Z'
labels:
  - tests
dependencies: []
priority: low
type: bug
ordinal: 225960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Seen once, in a cloud run on 2026-12-23 of the commit then called d4593a51: session-401.spec.ts, 'a switcher late refusal carries ?goback=<current channel>', timed out at the click on the Other row. Playwright had found the row; it was then detached from the page and never came back. 25 local repeats passed, and so did two other cloud runs that day of code with the same switcher. Cause unknown. From code reading only: Contextmenu closes the open menu on any click, wheel, touchmove or window scroll outside it, and any later declareMenu call replaces it, so either could take the switcher away. If it comes back, run it with --trace retain-on-failure and see what removed .accountSwitcher; if the app closes it by itself, people lose the menu too.
<!-- SECTION:DESCRIPTION:END -->
