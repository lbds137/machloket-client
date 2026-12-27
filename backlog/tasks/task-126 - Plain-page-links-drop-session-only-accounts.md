---
id: TASK-126
title: Plain page links drop session-only accounts
status: Done
assignee: []
created_date: '2026-11-24T16:01:00Z'
updated_date: '2026-12-27T10:05:39Z'
labels:
  - accounts
dependencies: []
priority: low
ordinal: 57920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Session-only accounts reach the next page only through pageNav.go's hand-off (src/webpage/utils/netUtils.ts). Plain same-tab anchors skip it: the login screen's reset-password link (src/webpage/login.ts:14-18), the links in index.html and 404.html, and badge and attachment links without target=_blank (src/webpage/user.ts:1786, 2174; src/webpage/file.ts:307). Following one signs a session-only account out. Fix shape: route same-origin anchor clicks through pageNav (or carry on pagehide), red-first per link class. Found in TASK-6's review.
<!-- SECTION:DESCRIPTION:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Shipped in PR #515 (01c2c46a). External badge, attachment, and static HTML links open in a new tab with rel=noopener noreferrer; e2e regression test verifies same-origin plain links preserve session-only accounts. Folded TASK-343 file.ts lows and PR #504 user.ts MANAGE_ROLES helper.
<!-- SECTION:FINAL_SUMMARY:END -->
