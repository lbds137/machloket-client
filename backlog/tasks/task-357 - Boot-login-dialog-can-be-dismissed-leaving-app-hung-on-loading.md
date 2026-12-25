---
id: TASK-357
title: Boot login dialog can be dismissed leaving app hung on loading
status: Done
assignee: []
created_date: '2026-12-25T05:33:05Z'
updated_date: '2026-12-25T06:41:00Z'
labels: []
dependencies: []
priority: low
ordinal: 281960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
At boot with no stored account, src/webpage/index.ts:148 awaits new Promise<Specialuser>((res) => makeLogin(true, "", res)). In src/webpage/login.ts:59-96, makeLogin passes trasparentBg = true into dialog.show(trasparentBg) (settings.ts:1579 show(hideOnClick = true)) with no onhide handler, so pressing Escape or clicking the backdrop closes the login dialog while the outer Promise stays pending and the page stays stuck on #loading. Found during TASK-356 review; verified in code.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Landed in PR #472 (232df77c).
<!-- SECTION:NOTES:END -->
