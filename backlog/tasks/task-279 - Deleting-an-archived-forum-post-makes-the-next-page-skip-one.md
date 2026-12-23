---
id: TASK-279
title: Deleting an archived forum post makes the next page skip one
status: In Progress
assignee: []
created_date: '2026-12-22T19:53:52Z'
updated_date: '2026-12-23T01:47:12Z'
labels:
  - forum
dependencies: []
priority: low
ordinal: 203960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Forum paging asks the server by offset (umap/search in src/webpage/channel.ts fetchThreads). From reading the code, not confirmed at runtime: once an archived post already read is deleted, the server's list is one shorter, so the next offset steps over one post, which stays off the list until a reload. Also from reading: a thread search answer already on its way when a post is deleted adds that post back.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 After an archived post is deleted, paging on shows every remaining post
- [ ] #2 A post deleted while a page is loading does not come back
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
The skipped post is confirmed by tests: four cases fail on the old code (forumArchivedSearch.test.ts).
<!-- SECTION:NOTES:END -->
