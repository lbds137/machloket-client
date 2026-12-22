---
id: TASK-260
title: 'Server settings: picking "invites disabled" as the join mode does nothing'
status: To Do
assignee: []
created_date: '2026-12-22T02:51:00Z'
labels: []
dependencies: []
priority: medium
type: bug
ordinal: 190920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
In Server settings > Community, "How can people join" offers the features DISCOVERABLE (only where discovery is on), COMMUNITY and INVITES_DISABLED. INVITES_DISABLED also has its own checkbox below it.

The form's preprocessor in src/webpage/guild.ts adds the picked join option to the features, then filters INVITES_DISABLED out and adds it back only when the checkbox is on. So picking "invites disabled" with the checkbox off sends features without it, and also without COMMUNITY.

Also, when the server has none of the three features, the select falls back to the last option, so it shows "invites disabled" although invites work.

Found by code reading (review of PR #370); older than that PR. Not reproduced in the running app.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Choosing the invites-disabled join mode either disables invites or is no longer offered beside the checkbox
- [ ] #2 A server with none of the listed features doesn't show invites as disabled
- [ ] #3 A unit test on the community form pins both
<!-- AC:END -->
