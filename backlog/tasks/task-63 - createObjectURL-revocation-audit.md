---
id: TASK-63
title: createObjectURL revocation audit
status: Done
assignee: []
created_date: '2026-11-19T22:21:00Z'
updated_date: '2026-12-28T08:40:36Z'
labels:
  - deferred
dependencies: []
priority: low
ordinal: 860
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Other createObjectURL sites never revoked, unaudited: channel.ts ~4082, file.ts ~252, media.ts ~411/~501 (the utils.ts staticImgMap case was settled by its own ruling — revoking there would break live images). Trigger: LOW batch.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-28 (PR #542, 71ef3aa1/1a0690bf): Added WeakMap + idempotent File.revokeUpHTML for draft attachment blob URLs (revoked on delete, Escape clear, sendMessage Ok, and NotOk when !putBack; sentHtmls captured before await). Documented intentional cache-lifetime retention on media.ts ID3 cover art (matching staticImgMap). Residual cross-channel/account-switch draft revocation noted on TASK-399.
<!-- SECTION:NOTES:END -->
