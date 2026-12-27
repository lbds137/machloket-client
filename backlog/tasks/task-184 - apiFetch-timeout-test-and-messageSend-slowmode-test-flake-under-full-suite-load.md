---
id: TASK-184
title: >-
  apiFetch timeout test and messageSend slowmode test flake under full-suite
  load
status: Done
assignee: []
created_date: '2026-11-26T17:31:00Z'
updated_date: '2026-12-27T06:05:17Z'
labels:
  - test
  - flake
dependencies: []
priority: medium
ordinal: 115920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
First sighting 2026-11-26, TASK-173 gate (deck-job mc-t173-gate, sha 8b165de7, swap ~6.5 GB): 2 failed / 2500 passed. (1) apiFetch.test.ts "timeout triggers the offline refusal path without waiting 30 s (fetch and XHR)": expected bubble.failed called 1 times, got 0 (apiFetch.test.ts:265, ran 5.5 s). (2) messageSend.test.ts "(slowmode (a JSON error body)) removes its bubble once, with no retry left on a removed bubble": expected [] to deeply equal ["NotOk"] (ran 6.3 s). TASK-173 touches neither path (localuser.ts gatewayAuthFailed only). Both files alone in the same tree: 117/117 passed. Inference, not runtime-confirmed: vi.waitFor default timeout or real-timer waits too short under load. Trigger: a second sighting of either test promotes this to a structural fix (wait on observable state, red-first under load).
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-27: Fixed in PR #505 (2913c1e5). Removed both requestAnimationFrame awaits in Channel.sendMessage (src/webpage/channel.ts) so sends do not stall in hidden tabs or throttled Vitest iframes; pinned rAF-stalled text/attachment sends in apiFetch.test.ts and messageSend.test.ts. Red-first: task184-red-53630f8a99-20261227T051450Z (3 failed / 4618). Green: task184-fix-62f3c5872f-20261227T053628Z (365/365 files, 4619/4619 tests) + 15/15 CI checks.
<!-- SECTION:NOTES:END -->
