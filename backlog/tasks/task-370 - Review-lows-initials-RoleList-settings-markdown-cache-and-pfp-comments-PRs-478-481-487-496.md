---
id: TASK-370
title: >-
  Review lows: initials, RoleList/settings, markdown cache and pfp comments (PRs
  #478, #481, #487, #496)
status: To Do
assignee: []
created_date: '2026-12-26T20:56:13Z'
updated_date: '2026-12-27T01:53:42Z'
labels:
  - review-lows
  - ui
dependencies: []
priority: low
type: chore
ordinal: 294960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Split from TASK-350 (verified open on main; PR #481 role.ts vsmaller and PR #487 markdown.ts cap comment already shipped):

- (Optional) Decide whether a guild whose initials come out empty (e.g. a guild named 's) should fall back to the raw name's first grapheme instead of rendering a blank icon (src/webpage/utils/initials.ts).
- (Optional) Add a channel = false RoleList test or comment noting vsmaller on the non-channel path (PR #481).
- (Optional) Consider returnFromSub() cleanup in src/webpage/settings.ts if needed later (PR #481).
- (Optional) Optionally exempt negative-cache hits from mention budget via a public Localuser.hasCachedMiss(id) (PR #487).
- (Optional) Split the failedSrcs comment sentence in src/webpage/user.ts:949-951 for readability (PR #496).
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-26 (PR #500, TASK-363 round-2 review lows):
- Drop the redundant requestStoragePersistence() call from Directory.createHome() in src/webpage/utils/utils.ts (boot-time module call already invokes it).
- Optionally add a unit test exercising MarkDown.boxupdate with computedLength on an unfocused box when window.getSelection().rangeCount === 0 (src/webpage/markdown.ts).
<!-- SECTION:NOTES:END -->
