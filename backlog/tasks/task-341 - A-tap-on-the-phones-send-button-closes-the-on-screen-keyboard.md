---
id: TASK-341
title: A tap on the phone's send button closes the on-screen keyboard
status: Done
assignee: []
created_date: '2026-12-24T09:26:29Z'
updated_date: '2026-12-24T11:58:53Z'
labels: []
dependencies: []
priority: low
type: enhancement
ordinal: 265960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Measured in the browser test on 2026-12-24: after a tap on #mobileSend the focus is on nothing, so on a phone the keyboard goes away after each message (not checked on a device). Discord's app keeps it up (unverified). Holding the focus in the box on the button's pointerdown or mousedown would keep it; check the emoji and GIF buttons at the same time, and how it feels on the phone. A keyboard press already gives the focus back (#449).
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
The button's mousedown no longer takes the focus. The emoji button already did this; the GIF button opens a search field that takes the focus on purpose. The feel on the phone is Lila's to check (docs/local/lila-walk.md).
<!-- SECTION:NOTES:END -->
