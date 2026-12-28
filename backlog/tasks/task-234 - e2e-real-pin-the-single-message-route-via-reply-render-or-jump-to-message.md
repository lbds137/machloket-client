---
id: TASK-234
title: 'e2e-real: pin the single-message route via reply-render or jump-to-message'
status: Deferred
assignee: []
created_date: '2026-12-11T08:48:00Z'
updated_date: '2026-12-28T14:36:15Z'
labels: []
dependencies: []
priority: low
ordinal: 165920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Deferred on 12-28 (Lila). Trigger: next local e2e-real run or TASK-362 CI.

PR #298 review finding 3: getmessage now fetches GET .../messages/<id> directly. Route presence was confirmed live on the default-listed instance (spacebar.chat well-known -> api.rory.server.spacebar.chat: auth-gated 40001 on the exact route vs 404 Endpoint not found on a fake route, probed 2026-12-11, unauthenticated). A self-hosted server old enough to lack the route would read every uncached reply/jump target as deleted (gone reads as gone is the contract, so no client-side fallback is correct). e2e-real should exercise reply render or jump-to-message against the harness server so the route is pinned for real, not just for the flagship instance. Note: no e2e-real spec currently covers replies (checked e2e-real/: account-switch, backup-codes, channel-move, cross-tab-logout, message-limit, mfa-*, row9, security-key, smoke, thread-state, welcome-screen).
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Review leftovers that belong to this task (read against the code 2026-12-17, still open then):
- L029.1 message fetch: After TASK-234 pins the route on e2e-real, disposition the 405/501-only fallback idea (likely ruled out by the gone-reads-as-gone contract). [src/webpage/channel.ts:1758-1780 — getmessage reads a 404 as gone with no route-missing fallback; the parked 405/501-fallback idea stands and TASK-234 (open, 'no client-side fallback is correct') is the entry's own ...]
<!-- SECTION:NOTES:END -->
