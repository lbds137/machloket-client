---
id: TASK-317
title: The friends tabs and add-friend form are chosen by device, not by layout
status: To Do
assignee: []
created_date: '2026-12-23T17:34:14Z'
labels: []
dependencies: []
priority: medium
ordinal: 241960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
direct.ts builds the friends menu button and the add-friend dialog when the device is a phone or tablet (mobile), so a narrow window on a computer gets the full row of tabs and a tablet with room for the tabs gets the menu. Ask inPhoneLayout() and rebuild on onPhoneLayoutChange. Split from TASK-310.
<!-- SECTION:DESCRIPTION:END -->
