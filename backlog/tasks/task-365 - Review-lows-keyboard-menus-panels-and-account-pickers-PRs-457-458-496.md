---
id: TASK-365
title: 'Review lows: keyboard menus, panels and account pickers (PRs #457, #458, #496)'
status: To Do
assignee: []
created_date: '2026-12-26T20:56:08Z'
labels:
  - review-lows
  - accessibility
dependencies: []
priority: low
type: chore
ordinal: 289960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Split from TASK-350 (verified open on main; shipped PR #457/#458 items dropped):

- A server's row drawn anew while its menu is open doesn't get focus back (no findRebuilt in src/webpage/guild.ts). Channel's findRebuilt always gives the row's first button.
- Pins opened with the mouse, then the menu key on a pinned message: Escape leaves focus on nothing.
- Escape for every panel now yields only to layers opened after it. Test a profile opened over settings (it should close before they do); note a page panel opened behind a dialog by key would close before the dialog.
- The account rows are built in three places: templatePage.ts, oauth2/auth.ts and utils/switcher.ts. Share one builder.
- AccountSwitcher.show never settles when closed without a pick. No caller needs it yet.
- No keyboard test for the log-in-or-create row of the bot's account picker, nor for the switcher's Create account row.
- Add a test in src/webpage/utils/viewKeys.test.ts that a late close from a previous setServerHeader arming does not reset aria-expanded while the new arming menu is open.
<!-- SECTION:DESCRIPTION:END -->
