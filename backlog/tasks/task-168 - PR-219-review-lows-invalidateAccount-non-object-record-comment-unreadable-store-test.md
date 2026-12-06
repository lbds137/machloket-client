---
id: TASK-168
title: >-
  PR #219 review lows: invalidateAccount non-object record comment;
  unreadable-store test
status: Done
assignee: []
created_date: '2026-11-26T00:42:00Z'
updated_date: '2026-12-06T23:37:00Z'
labels:
  - auth
  - test
dependencies: []
priority: low
ordinal: 99920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
claude-review on PR #219 (TASK-155). (1) utils.ts ~925-929: a stored users[uid] that exists but is not an object is now left untouched (it was overwritten with a logged-out record); intended, other readers skip non-objects, but say so in the comment. (2) No test pins the unreadable/corrupt-store branch of invalidateAccount (persist now false instead of a refused save): corrupt userinfos + confirmed-dead 401 -> live instance flips, nothing throws, store untouched.
<!-- SECTION:DESCRIPTION:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Landed in PR #275 (5ff0363d): added comment in invalidateAccount documenting that non-object stored users[uid] records are intentionally left untouched, plus corrupt-JSON and non-object users[uid] unit pins in rekeyGuard.test.ts.
<!-- SECTION:FINAL_SUMMARY:END -->
