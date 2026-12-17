---
id: TASK-241
title: A group DM's name goes blank when the last other person leaves
status: To Do
assignee: []
created_date: '2026-12-17T20:11:00Z'
labels:
  - group-dm
dependencies: []
priority: medium
ordinal: 172920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Why: user-visible. Found by reading the code on 2026-12-17; not reproduced in a browser.

src/webpage/direct.ts:553-558: refreshDefaultNameIfUnnamed sets the name to defaultName(), which returns an empty string once no other recipient is left (:603-605), so the name and its span go blank.

Fix: fall back to the user's own username (defaultName() || localuser.user.username), with a test.
<!-- SECTION:DESCRIPTION:END -->
