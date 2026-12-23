---
id: TASK-312
title: Header icons, member rows and search results can't be used from the keyboard
status: Done
assignee: []
created_date: '2026-12-23T15:28:25Z'
updated_date: '2026-12-23T21:46:41Z'
labels: []
dependencies: []
priority: medium
ordinal: 236960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
From the work on TASK-311 (code reading, not run). The header's pins and inbox icons have no tab stop, and neither do the rows of the member list or the search results, so the views TASK-311 opened to the keyboard have little to act on once inside. Between 601 and 1000 px the folded search box is a tab stop with no width, and its magnifier isn't one. With the channel list showing in the phone layout, Tab still goes on into the chat out of sight beside it. utils/viewKeys.ts has actAsButton and setCovered for this; new buttons should be real ones where the markup allows (docs/design/interaction-states.md).
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
First half merged in PR #433 (2026-12-23): Tab goes only to what shows; the search icon, direct messages, Friends and category headers work from the keyboard. e2e/tab-order.spec.ts covers it.

Second half, still to do:
- #pinnedMDiv and #inboxMDiv in app.html become real buttons with a name (new strings in translations/en.json) and at least 24px; the handlers in index.ts move to them, keeping the inbox's mousedown stop and the glyph's rect for placing the panel. The header markup is copied in the headerGap, membersView, searchView, firstPageReask and instanceFeatureFlags tests. #memberlisttoggleicon and #updateIcon need the same.
- A panel opened by key (pins, inbox, profile) takes the focus, gives Escape to close, and hands the focus back. One place around Contextmenu is better than three. A fading menu still counts as open in inboxClick, so test Escape then Enter at once.
- Member rows through actAsButton, the profile placed at the row for a key press. memberListTap.test.ts sends clicks with detail 0 and real coordinates, so tell a key press by detail 0 and coordinates 0,0. Keep the focus when the list is rebuilt.
- press in viewKeys.ts must act only when event.target is event.currentTarget, since rows hold links and buttons.
- Rows of results, pins and the inbox hold focusable children, and role=button hides those from a screen reader. Plan: a focusable row without the button role that opens on Enter, with no visible change.
- Check first that the e2e mock answers the pins and inbox preview routes.

Second half merged in PR #434 (2026-12-23). e2e/panel-keys.spec.ts covers it. Also fixed there: a new pin in any channel lit the open channel's pin icon, and letters typed right after emptying the search box could vanish.
<!-- SECTION:NOTES:END -->
