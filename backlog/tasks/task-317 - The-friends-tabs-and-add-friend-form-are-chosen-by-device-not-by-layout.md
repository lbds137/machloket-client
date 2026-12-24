---
id: TASK-317
title: The friends tabs and add-friend form are chosen by device, not by layout
status: Done
assignee: []
created_date: '2026-12-23T17:34:14Z'
updated_date: '2026-12-24T02:07:30Z'
labels: []
dependencies: []
priority: medium
ordinal: 241960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
direct.ts builds the friends menu button and the add-friend dialog when the device is a phone or tablet (mobile), so a narrow window on a computer gets the full row of tabs and a tablet with room for the tabs gets the menu. Ask inPhoneLayout() and rebuild on onPhoneLayoutChange. Split from TASK-310.
<!-- SECTION:DESCRIPTION:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Merged in #438 (66e1902f). style.css shows the row or the menu button by width, and direct.ts falls back to the button where the row doesn't fit. Add friend asks inPhoneLayout() when it opens. Nothing is rebuilt on a change of width, so onPhoneLayoutChange wasn't needed. The open tab isn't marked: TASK-332.
<!-- SECTION:FINAL_SUMMARY:END -->
