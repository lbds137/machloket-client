---
id: TASK-277
title: Shared dialogs have no role or name and don't give focus back
status: Done
assignee: []
created_date: '2026-12-22T16:13:44Z'
updated_date: '2026-12-22T17:26:35Z'
labels:
  - accessibility
dependencies: []
priority: medium
type: bug
ordinal: 201960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Dialog in src/webpage/settings.ts opens without a dialog role or accessible name, and when it closes, focus is not returned to where it was. PR #389 gave one message (a removed permission entry) role="alertdialog" and a label; the shared class still needs it. Trap: Dialog closes on Escape key-down and Settings closes on Escape key-up, so returning focus at once lets one Escape close both.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Every Dialog has a dialog role and an accessible name
- [x] #2 Closing a Dialog returns focus to the element that had it
- [x] #3 One Escape press closes only the Dialog, not the settings page behind it
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
PR #390: every Dialog has a role and a name, gives focus back when it closes, and the key press that closed it no longer reaches what is behind. Leftovers are carried as lows.
<!-- SECTION:FINAL_SUMMARY:END -->
