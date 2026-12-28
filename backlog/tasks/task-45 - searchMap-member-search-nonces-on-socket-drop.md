---
id: TASK-45
title: 'searchMap: member-search nonces on socket drop'
status: Done
assignee: []
created_date: '2026-11-19T22:20:00Z'
updated_date: '2026-12-28T07:52:05Z'
labels:
  - gateway
  - deferred
dependencies: []
priority: low
ordinal: 660
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Member-search nonces (searchMap, localuser gotChunk) are not settled on a socket drop the way member lookups now are; a resume's replay usually answers it, a full reconnect leaves the search promise pending. Trigger: next member-search touch.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-28 (card audit): Already covered by 022a6d51 (abandonMemberRequests() at localuser.ts:8695-8719 clears searchMap and settles every pending search with an empty chunk; called from socketClosed() at localuser.ts:1628; tested in memberLookupDrops.test.ts:341).
<!-- SECTION:NOTES:END -->
