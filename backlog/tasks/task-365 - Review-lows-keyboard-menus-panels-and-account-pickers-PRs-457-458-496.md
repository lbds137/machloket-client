---
id: TASK-365
title: 'Review lows: keyboard menus, panels and account pickers (PRs #457, #458, #496)'
status: Done
assignee: []
created_date: '2026-12-26T20:56:08Z'
updated_date: '2026-12-28T05:55:46Z'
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

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-27 (PR #517, 7b5a1069): Shipped Guild.contextmenu.findRebuilt, Channel.contextmenu.findRebuilt active-control/forum-post matching, mouse-opened Pins+Inbox notePanelOpener Escape return, profile-over-Settings Escape test, bot picker log-in-or-create keyboard test, AccountSwitcher Create account keyboard test, and setServerHeader late-close aria-expanded test. Remaining original items: shared account-row builder (templatePage.ts/oauth2/auth.ts/utils/switcher.ts) and AccountSwitcher.show settling when closed without a pick. Added PR #517 r1 PASS (0M/6L) lows for this area: (4) make Channel.contextmenu.findRebuilt byClass fallback independent of state classes and consider scoping forum-post lookup; (6) add tests for Inbox notePanelOpener and disconnected Guild.HTMLicon, and consider driving profile-over-Settings through the production profile opener.

2026-12-27 (PR #531, TASK-351 r1 PASS 0M/5L): (1) if a third menu opener tracks aria-expanded + Contextmenu.onClose, extract a shared trackMenuExpanded helper beside enterMenu (channel.ts + serverHeader.ts); (2) visually check .muteOptDiv overlap over mute button on a phone; (3) assert visible focus outline on voice buttons in CSS test; (4) replace two-microtask waits in voiceControlsKeys.test.ts stale-open tests with a macrotask wait and compare theme CSS vars instead of hard-coded RGB; (5) keep aria-haspopup="dialog" aligned with Contextmenu role.

2026-12-27 (PR #533, r2 PASS 0M/5L, 3e93c360): (A) redrawFocusedMediaMessages only covers channelfocus — consider redrawing cached non-focused channels on focus or documenting focused-channel-only scope; (B) document or align picker/gate behaviour when /_spacebar/api/v1/integrations/gif fails (gifProvidersLoaded stays false); (C) manually check scroll position during one-time media redraw on a long channel; (D) share one single-string isKlipyProvider helper in utils/klipy.ts between makeGifBox and hasKlipyProvider; (E) optionally expose refreshGifProviders to tests without as-unknown casts.

2026-12-28: Shipped in PR #539 (7305ec0b). Manual phone/scroll checks moved to TASK-396 (Deferred); remaining minor items + PR #539 r1 lows folded into TASK-395.
<!-- SECTION:NOTES:END -->
