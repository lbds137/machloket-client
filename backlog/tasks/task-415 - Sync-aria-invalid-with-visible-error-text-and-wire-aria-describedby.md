---
id: TASK-415
title: Sync aria-invalid with visible error text and wire aria-describedby
status: In Progress
assignee: []
created_date: '2027-01-02T05:25:37Z'
updated_date: '2027-01-02T09:11:34Z'
labels: []
dependencies: []
priority: low
ordinal: 338960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
PR #559 review finding 5: typing clears aria-invalid while .suberror / .interactionModalError stays visible until the next submit. Keep aria-invalid synced with visible error text and link fields via aria-describedby. Note: TASK-413 handles Form's side; InteractionModal still needs matching sync/linkage.
<!-- SECTION:DESCRIPTION:END -->
