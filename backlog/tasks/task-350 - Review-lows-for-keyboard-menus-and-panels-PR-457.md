---
id: TASK-350
title: Review lows for keyboard menus and panels (PR 457)
status: To Do
assignee: []
created_date: '2026-12-24T18:49:42Z'
labels:
  - review-lows
  - accessibility
dependencies: []
priority: low
type: bug
ordinal: 274960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
All low, from the reviews of TASK-326 (PR #457):
- LayeredEvent (contextmenu.ts) works out a keyboard click twice; use fromKeyboard from viewKeys.ts once.
- enterMenu (panelFocus.ts): an empty aria-label leaves the menu without a name (|| in place of ??), and the cut at 80 can split an emoji.
- enterPanel's key listener stays until the next key press after the menu has closed.
- A server's row drawn anew while its menu is open doesn't get the focus back (no findRebuilt there). Channel's findRebuilt always gives the row's first button.
- Pins opened with the mouse, then the menu key on a pinned message: Escape leaves the focus on nothing.
- Escape for every panel now yields only to layers opened after it. Test a profile opened over settings: it should close before they do. A page panel opened behind a dialog by key would close before the dialog.
- serverHeader.ts: aria-expanded while the menu is open (from PR #439).
- Firefox: a real key press on a menu is unverified, as Playwright's Firefox sends no contextmenu for it.
<!-- SECTION:DESCRIPTION:END -->
