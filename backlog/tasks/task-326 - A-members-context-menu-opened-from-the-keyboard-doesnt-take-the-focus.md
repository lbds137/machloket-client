---
id: TASK-326
title: A member's context menu opened from the keyboard doesn't take the focus
status: Done
assignee: []
created_date: '2026-12-23T21:46:36Z'
updated_date: '2026-12-24T18:49:43Z'
labels: []
dependencies: []
priority: low
type: bug
ordinal: 250960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found while doing TASK-312, from code reading. Member rows are Tab stops since PR #434, so the menu key can open their context menu, but the menu doesn't take the focus. utils/panelFocus.ts has the way in and out for panels. Check the other rows that have a menu (messages, channels) at the same time.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Measured in the test Chromium, 2026-12-24: the menu key and Shift+F10 send a contextmenu event at the middle of the focused element with button -1; a right click sends button 2. So LayeredEvent's check for (0, 0) in contextmenu.ts never matches a real key press there, and the unit test for it passes on a made-up event. Tell the two apart by button, and check what Firefox sends.

Shipped in PR #457 (53c2fc0d, merged 2026-12-24). The button doesn't tell the menu key from a touch: per Chromium's source a long touch gives -1 too, so utils/menuKey.ts goes by the press before the event. Firefox is unverified: Playwright's Firefox sends no contextmenu for a key press; one press of the menu key in a real Firefox settles it. Leftovers are in the two tasks filed the same day (switcher and voice controls, review lows).
<!-- SECTION:NOTES:END -->
