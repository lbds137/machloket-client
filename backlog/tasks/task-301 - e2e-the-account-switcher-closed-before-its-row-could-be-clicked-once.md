---
id: TASK-301
title: 'e2e: the account switcher closed before its row could be clicked, once'
status: To Do
assignee: []
created_date: '2026-12-23T11:16:00Z'
updated_date: '2026-12-27T07:23:35Z'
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

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-27: 2nd sighting in cloud run task377-fix-r2-b2cd58a1ca-20261227T070237Z on [chromium-phone] e2e/session-401.spec.ts:267 ('a switcher late refusal carries ?goback=<current channel>'), exact same timeout clicking .accountSwitcher .switchtable 'Other' (element detached from DOM, retrying).
<!-- SECTION:NOTES:END -->
