---
id: TASK-30
title: 'Mock fixture: one history served to every channel id'
status: Deferred
assignee: []
created_date: '2026-11-19T22:20:00Z'
updated_date: '2026-12-28T14:36:23Z'
labels:
  - e2e
  - test-robustness
  - deferred
dependencies: []
priority: low
ordinal: 510
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Deferred on 12-28 (Lila). Trigger: next e2e/mock/index.ts touch.

Any spec opening two message-bearing channels gets shared message ids, which the client's user-wide maps treat as one chain (cost 11-02: a false data-loss bug, ~1h of probing). Fix: serve full history for the primary channel id only, per-channel/empty for extras; check which existing specs read history in a second channel. Trigger: the next spec needing second-channel history, or the next mock change.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Review leftovers that belong to this task (read against the code 2026-12-17, still open then):
- L028.2 e2e mock: Drop the dead ?around= branch and add a stored-message-or-404-{code:10008} GET /messages/:id handler next time e2e/mock is touched. [e2e/mock/index.ts:1744-1747 keeps the ?around= branch whose getmessage comment is stale (the client sends no ?around= anywhere in src; getmessage uses the single route, channel.ts:1767), and the mock has no GET ...]
<!-- SECTION:NOTES:END -->
