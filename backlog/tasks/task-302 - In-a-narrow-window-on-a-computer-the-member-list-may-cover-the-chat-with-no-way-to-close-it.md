---
id: TASK-302
title: >-
  In a narrow window on a computer the member list may cover the chat with no
  way to close it
status: Done
assignee: []
created_date: '2026-12-23T11:35:24Z'
updated_date: '2026-12-23T14:56:33Z'
labels: []
dependencies: []
priority: low
ordinal: 226960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Below 600px the style sheet shows the phone layout. On a device that isn't a touch device, utils/membersView.ts is not installed, the member list switch (#memberlisttoggle) starts checked and its icon is hidden, and style.css slides the panel over the chat while the switch is checked. Seen in a 500px window: the panel is as wide as the window and the icon is not displayed. Not yet confirmed with the chat open. Found while fixing TASK-299; onPhoneLayoutChange in utils/phoneLayout.ts could install the phone views by layout instead of by device.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Shipped in PR #425 (af639925).
<!-- SECTION:NOTES:END -->
