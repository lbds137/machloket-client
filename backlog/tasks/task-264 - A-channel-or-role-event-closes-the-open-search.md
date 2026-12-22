---
id: TASK-264
title: A channel or role event closes the open search
status: Done
assignee: []
created_date: '2026-12-22T06:05:23Z'
updated_date: '2026-12-22T06:09:21Z'
labels: []
dependencies: []
priority: medium
type: bug
ordinal: 192920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Any channel or thread create, update or delete in the open guild, a new DM while the DMs are open, or a change to your own roles reloads the whole sidebar (Localuser.loadGuild forced). That empties the search box and closes the results, though nobody asked for it. A new DM also drops the open DM's highlight and empties the voice area. Redraw only the channel list on these events. TASK-65 lists a sibling (drag-restore), which already redraws in place.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Channel and thread create, update and delete events leave an open search alone
- [x] #2 A change to your own roles leaves an open search alone
- [x] #3 A new DM leaves an open search and the voice area alone
- [x] #4 The open DM (or Friends) stays highlighted when a new DM arrives
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Gateway events redraw only the channel list (Guild.redrawChannelList, now also for the DMs). Pinned by searchSurvivesEvents.test.ts. Deleting the open DM still closes its search, since a DM search asks about that DM alone.
<!-- SECTION:FINAL_SUMMARY:END -->
