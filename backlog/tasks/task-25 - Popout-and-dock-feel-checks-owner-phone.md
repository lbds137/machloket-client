---
id: TASK-25
title: Popout and dock feel checks (owner phone)
status: To Do
assignee: []
created_date: '2026-11-19T22:20:00Z'
updated_date: '2026-12-27T14:20:54Z'
labels:
  - parity
  - owner-input
dependencies: []
priority: medium
ordinal: 440
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Human-only feel checks (all code and overflow e2e checks shipped in PR #518): (1) tap and hold a server icon on the left dock — tint-only today, decide if a darker pressed tint is wanted; (2) open a user popout with many roles/badges on a real phone and confirm the look feels clean and readable.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Needs Lila (action): feel verdict on the dock hover - tint-only today; say if you want a pressed tint (one-liner). Rides the walk.

2026-12-27: Checked code on main — PM1 (role-chip x/+), PM2 (channel-menu || true wart), and PM3 (mute-guild) are all shipped. Remaining work is waiting on Lila's phone-walk feel verdict (dock hover tint-only vs pressed tint, and 412 px popout/role-chip overflow look).

2026-12-27: Scoped down to human-only steps after automated popout overflow e2e shipped in PR #518 (e2e/user-popout.spec.ts).
<!-- SECTION:NOTES:END -->
