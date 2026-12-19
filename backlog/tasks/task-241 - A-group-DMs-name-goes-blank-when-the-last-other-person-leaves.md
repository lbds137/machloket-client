---
id: TASK-241
title: A group DM's name goes blank when the last other person leaves
status: Done
assignee: []
created_date: '2026-12-17T20:11:00Z'
updated_date: '2026-12-19T23:36:00Z'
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

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Merged in PR #328 (dbd7efcf, 2026-12-19): Group.defaultName() falls back to this.localuser.user.username when this.users joins empty; folded PR #281 lows 2 and 3 from TASK-243. Cloud-test green (task-241-69960ebff3-20261219T231318Z: 309/309 files, 3322/3322 tests, 213 e2e); claude-review PASS with 4 lows carried as L110-L113 in docs/local/next-pr-lows.md.
<!-- SECTION:NOTES:END -->
