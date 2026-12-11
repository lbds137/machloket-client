---
id: TASK-234
title: 'e2e-real: pin the single-message route via reply-render or jump-to-message'
status: To Do
assignee: []
created_date: '2026-12-11T08:48:00Z'
labels: []
dependencies: []
priority: low
ordinal: 165920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
PR #298 review finding 3: getmessage now fetches GET .../messages/<id> directly. Route presence was confirmed live on the default-listed instance (spacebar.chat well-known -> api.rory.server.spacebar.chat: auth-gated 40001 on the exact route vs 404 Endpoint not found on a fake route, probed 2026-12-11, unauthenticated). A self-hosted server old enough to lack the route would read every uncached reply/jump target as deleted (gone reads as gone is the contract, so no client-side fallback is correct). e2e-real should exercise reply render or jump-to-message against the harness server so the route is pinned for real, not just for the flagship instance. Note: no e2e-real spec currently covers replies (checked e2e-real/: account-switch, backup-codes, channel-move, cross-tab-logout, message-limit, mfa-*, row9, security-key, smoke, thread-state, welcome-screen).
<!-- SECTION:DESCRIPTION:END -->
