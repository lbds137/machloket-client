---
id: TASK-252
title: 'Review lows: favorites frecency store'
status: To Do
assignee: []
created_date: '2026-12-17T21:22:35Z'
labels:
  - review-lows
dependencies: []
priority: low
ordinal: 183920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Leftovers from the PR #307 review (claude-review PASS f134a006, merged d63ef872), read against main on 2026-12-17 (carried-lows.md triage). Evidence in brackets. A PR touching favorites takes any line; tick with the PR number or the decline reason.

- [ ] PR #307(1) favorites.test: extend the unsafe-key test to also assert (Object as any).totalUses === undefined and Object.hasOwn(maps.sticker_frecency, constructor) === false, so the pin covers pollution onto Object itself, not only Object.prototype (current pins: addStickerFreq(constructor) at favorites.test.ts:783 and hasOwn(net, toString) at :883 — the asked pins are absent, verified).
- [ ] PR #307(2) favorites: optionally comment in recordFrecencyUse whether reserved-name keys (__proto__/constructor/prototype) can ever be real emoji/sticker keys.
- [ ] PR #307(3) favorites: pre-existing — consider rejecting far-future timestamps in recentUseAgeDays (currently clamped to age 0 via Math.max, favorites.ts:40-47 — verified; pinned deliberately at favorites.test.ts:400/:630, so moving it moves pins on purpose).
- [ ] PR #307(4) favorites: nit — readability of the existing as unknown as freq cast in recordFrecencyUse.
<!-- SECTION:DESCRIPTION:END -->
