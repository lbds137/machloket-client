---
id: TASK-393
title: Forum deleted-tag edit and form input accessible names
status: Done
assignee: []
created_date: '2026-12-28T00:29:25Z'
updated_date: '2026-12-28T02:25:33Z'
labels:
  - forum
  - a11y
dependencies: []
priority: medium
ordinal: 317960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Two client bugs to fix together: (1) Forum post tag editing (editTags in src/webpage/channel.ts) seeds selected tags from all appliedTags including ids the parent forum no longer offers; since deleted tags have no toggle button they stay in the PATCH payload and the server rejects the unknown id. Filter initial selected tags to ids present in the parent forum available tags (matching New post) and add a unit test. (2) TextInput and DateInput in src/webpage/settings.ts render their label in a plain span without associating it with the input, so screen readers announce an unnamed field. Give the input the label as its accessible name when the label is non-empty, with unit tests for both classes.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Addition (2026-12-27): Forum New post form showError in renderForum (src/webpage/channel.ts:3743-3752) has no role="alert" and clears after 5000ms via setTimeout. Verified in code. Add role="alert" so it is announced, and keep the error visible until the next submit attempt or until the user changes the post (title/body/tags), with one test for each.

2026-12-27: Merged PR #535 (a193c76d). claude-review r1 PASS (0M/6L); first cloud run green.
<!-- SECTION:NOTES:END -->
