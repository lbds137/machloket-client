---
id: TASK-415
title: Sync aria-invalid with visible error text and wire aria-describedby
status: Done
assignee: []
created_date: '2027-01-02T05:25:37Z'
updated_date: '2027-01-02T09:45:08Z'
labels: []
dependencies: []
priority: low
ordinal: 338960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
PR #559 review finding 5: typing clears aria-invalid while .suberror / .interactionModalError stays visible until the next submit. Keep aria-invalid synced with visible error text and link fields via aria-describedby. Note: TASK-413 handles Form's side; InteractionModal still needs matching sync/linkage.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
InteractionModal side shipped in PR #562 (c7315432); Form side is in Draft PR #560 (TASK-413).
<!-- SECTION:NOTES:END -->
