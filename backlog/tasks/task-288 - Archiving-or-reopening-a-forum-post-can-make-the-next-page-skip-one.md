---
id: TASK-288
title: Archiving or reopening a forum post can make the next page skip one
status: Done
assignee: []
created_date: '2026-12-23T02:16:13Z'
updated_date: '2026-12-23T03:48:28Z'
labels: []
dependencies: []
priority: low
ordinal: 212960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The server pages archived posts by position. Reopening an archived post (sending in it does that) makes the list one shorter, and archiving one makes it longer. updateChannel in src/webpage/channel.ts notices the switch but does not move the paging place, so the next page can step over a post, as deletions did before TASK-279. From the review of PR #400, by reading the code, not run.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 After an archived post that was already loaded is reopened, the next page of archived posts skips none
- [x] #2 After a post is archived, the next page of archived posts skips none
<!-- AC:END -->
