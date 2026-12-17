---
id: TASK-246
title: 'Review lows: gateway deep links and ended-account routing'
status: To Do
assignee: []
created_date: '2026-12-17T21:20:32Z'
labels:
  - review-lows
dependencies: []
priority: low
ordinal: 177920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Leftovers from reviews of merged PRs, read against main on 2026-12-17 (carried-lows.md triage). Evidence in brackets. A PR touching the area takes any line; tick with the PR number or the decline reason.

- [ ] PR #278(1) gatewayResume.test: add a unit test for op 9 -> close 1006 (transport drop after invalid session) routing to the backoff path (the file has op9+4006 and plain 1006 tests at :93/:185-215 but not this sequence — verified).
- [ ] PR #278(2) localuser: keep production openResolvedGuild aligned with the frozen mobile layout const — inject or stub for tests instead of the live isMobile() call (localuser.ts:2714 — verified).
- [ ] PR #278(3) localuser: reconsider the 15 s lapse rewriting a deliberate deep link to /channels/@me, or gate it on guild streaming completion (decision line).
- [ ] PR #278(4) localuser: document or guard init() running on RESUMED while an interrupted gottenReady is still building guildids (not confirmed this pass).
- [ ] PR #278(5) localuser: add a one-line comment on the second clearPendingUrlGuild immediately before this.pendingUrlGuild = pending in resolveUrl explaining why it is needed across the await fallback.loadChannel yield (not confirmed whether the comment landed).
- [ ] D8 slice-2 r3 L5 index: the /channels boot refusal returns after routeToLoginOnce() with the loading screen still up until nav completes (index.ts:138 — verified; cosmetic, same as localuser.ts:395).
<!-- SECTION:DESCRIPTION:END -->
