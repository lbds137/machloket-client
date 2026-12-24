---
id: TASK-350
title: Review lows for keyboard menus, panels and account pickers (PRs 457, 458)
status: To Do
assignee: []
created_date: '2026-12-24T18:49:42Z'
updated_date: '2026-12-24T19:45:15Z'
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
All low, from the reviews of TASK-326 (PR #457). The keyboard click worked out twice, the empty aria-label and the cut emoji were done in PR #458.
- enterPanel's key listener stays until the next key press after the menu has closed.
- A server's row drawn anew while its menu is open doesn't get the focus back (no findRebuilt there). Channel's findRebuilt always gives the row's first button.
- Pins opened with the mouse, then the menu key on a pinned message: Escape leaves the focus on nothing.
- Escape for every panel now yields only to layers opened after it. Test a profile opened over settings: it should close before they do. A page panel opened behind a dialog by key would close before the dialog.
- serverHeader.ts: aria-expanded while the menu is open (from PR #439).
- Firefox: a real key press on a menu is unverified, as Playwright's Firefox sends no contextmenu for it.

From the review of TASK-349 (PR #458):
- AccountSwitcher.show enters the switcher through enterMenu, which names it after the pressed button, and then names it again. Split the search for the opener out of enterMenu.
- The Switch accounts item (localuser.ts) casts document.activeElement; check instanceof HTMLElement.
- The account rows are built in three places: templatePage.ts, oauth2/auth.ts and utils/switcher.ts. Share one builder.
- AccountSwitcher.show never settles when it is closed without a pick. No caller needs it yet.
- The switcher's logOut() calls have no catch: a throw is an unhandled rejection. Fits with TASK-352.
- The bot's server picker repeats its heading as an aria-label; aria-labelledby would follow the heading.
- No keyboard test for the log-in-or-create row of the bot's account picker, nor for the switcher's Create account row.
<!-- SECTION:DESCRIPTION:END -->
