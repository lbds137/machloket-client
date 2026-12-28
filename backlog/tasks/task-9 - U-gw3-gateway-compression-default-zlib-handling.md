---
id: TASK-9
title: 'U-gw3: gateway compression default + zlib handling'
status: Done
assignee: []
created_date: '2026-11-19T22:20:00Z'
updated_date: '2026-12-28T08:40:31Z'
labels:
  - gateway
dependencies: []
priority: low
ordinal: 210
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
G4/G10 from gateway review 2. Known anchor: `src/webpage/devSettings.ts:6` default true plus the `!` gate at `src/webpage/localuser.ts:637` leaves compression OFF despite support; sweep the zlib path handling in the same unit.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-28 (PR #542, 71ef3aa1/1a0690bf, r1 BLOCK 1M/7L -> r2 PASS 0M/2L, both cloud runs green): Defaulted gatewayCompression to false (compression on), gated DecompressionStream/deflateWriters/op:2 compress on doComp, handled Blob+ArrayBuffer, fixed split Z_SYNC_FLUSH trailer check on concatenated arr, added balanced JSON object framer for coalesced flushes, and added failDecompress() reconnect on live-socket inflate/write errors. Residual lows tracked on TASK-399.
<!-- SECTION:NOTES:END -->
