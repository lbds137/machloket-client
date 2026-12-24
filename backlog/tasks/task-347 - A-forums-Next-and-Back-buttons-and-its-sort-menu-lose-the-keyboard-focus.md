---
id: TASK-347
title: A forum's Next and Back buttons and its sort menu lose the keyboard focus
status: Done
assignee: []
created_date: '2026-12-24T12:53:00Z'
updated_date: '2026-12-24T21:49:37Z'
labels: []
dependencies: []
priority: low
ordinal: 271960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found in the review of TASK-327; read from the code, not reproduced. Turning the page or changing the sort draws the list again (Channel.forumSearch, renderDiv), and the button in use goes with it, so the focus falls back to the page. TASK-327 fixed this for the tag filters only. Focus the same button in the new row, or the other one where it is off now.
<!-- SECTION:DESCRIPTION:END -->
