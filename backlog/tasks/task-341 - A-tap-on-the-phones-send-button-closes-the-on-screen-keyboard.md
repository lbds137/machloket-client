---
id: TASK-341
title: A tap on the phone's send button closes the on-screen keyboard
status: To Do
assignee: []
created_date: '2026-12-24T09:26:29Z'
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
