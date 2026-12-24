---
id: TASK-346
title: Quick clicks on a forum post's tags can save the wrong tags
status: Done
assignee: []
created_date: '2026-12-24T12:52:59Z'
updated_date: '2026-12-24T21:49:35Z'
labels: []
dependencies: []
priority: low
ordinal: 270960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found in the review of TASK-327; read from the code, not reproduced. Channel.editTags sends the whole tag list on every click without waiting for the click before it. If the server applies two requests out of order, the dialog shows both tags while the server holds one. And a late yes to an older click overwrites accepted, so a refusal after it goes back to the wrong list. Send one at a time, keeping only the newest list while one is out. Red first in channelRefusals.test.ts.
<!-- SECTION:DESCRIPTION:END -->
