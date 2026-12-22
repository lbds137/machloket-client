---
id: TASK-260
title: 'Server settings: picking "invites disabled" as the join mode does nothing'
status: Done
assignee: []
created_date: '2026-12-22T02:51:00Z'
updated_date: '2026-12-22T17:26:37Z'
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
- [x] #3 A unit test on the community form pins both
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
PR #390, no behaviour change. The report misread the option: its value is INVITES_DISABLED but it is labelled 'Invite only', meaning neither of the other two, and saves that way. A server with none of the listed features therefore correctly shows 'Invite only'. Turning invites off is the checkbox below. A comment in guild.ts says so and two tests in formChanges.test.ts pin it. Criteria 1 and 2 are left unchecked: they rest on the misreading.
<!-- SECTION:FINAL_SUMMARY:END -->
