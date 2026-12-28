---
id: TASK-372
title: Tab discard (freeze) loses session-only accounts on pages other than /channels
status: Deferred
assignee: []
created_date: '2026-12-27T04:07:09Z'
updated_date: '2026-12-28T14:36:57Z'
labels:
  - accounts
dependencies: []
priority: low
ordinal: 296960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Deferred on 12-28 (Lila). Trigger: owner reverses idle-token ruling or real-world discard reports.

From PR #499 (TASK-130) review note: browsers discard/freeze background tabs without running pagehide-style unload recovery on pages other than /channels, which drops in-memory session-only accounts on those pages. Tracked here as a Low follow-up.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-26 (priority rationale — kept Low):
1. Session-only mode only triggers when localStorage is completely full, and the user is explicitly told they will need to sign in again after a reload.
2. When a browser discards an idle background tab (typically non-/channels pages with no open WebSocket), returning to it performs a reload (document.wasDiscarded), matching that contract.
3. Keeping tokens alive across an indefinite tab discard would require writing them back to sessionStorage past the 10 s HANDOFF_TTL_MS, conflicting with the 2026-12-26 owner ruling against tokens at rest while idle.
<!-- SECTION:NOTES:END -->
