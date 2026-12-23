---
id: TASK-299
title: On a wide Android tablet, opening search hides the search box
status: Done
assignee: []
created_date: '2026-12-23T09:52:33Z'
updated_date: '2026-12-23T11:35:26Z'
labels:
  - bug
dependencies: []
priority: medium
ordinal: 223960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The client picks its phone behaviour from the user agent (isMobile, utils/utils.ts) and its phone styles from the window width. Seen in Chromium with a phone user agent in a 1280x720 window, on 2026-12-23: tapping the header search moves #searchBox to the side panel, where it is focused but not visible, and the magnifier drops onto the pin. The same with the styles on main before TASK-294. Not tried on a real tablet.
<!-- SECTION:DESCRIPTION:END -->
