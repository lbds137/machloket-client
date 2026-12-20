---
id: TASK-252
title: 'Review lows: favorites frecency store'
status: Done
assignee: []
created_date: '2026-12-17T21:22:35Z'
updated_date: '2026-12-20T07:30:00Z'
labels:
  - review-lows
dependencies: []
priority: low
ordinal: 183920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Leftovers from the PR #307 review (claude-review PASS f134a006, merged d63ef872), read against main on 2026-12-17 (carried-lows.md triage). Evidence in brackets. A PR touching favorites takes any line; tick with the PR number or the decline reason.

- [x] PR #307(1) favorites.test: extend the unsafe-key test to also assert (Object as any).totalUses === undefined and Object.hasOwn(maps.sticker_frecency, constructor) === false, so the pin covers pollution onto Object itself, not only Object.prototype — landed in PR #336 (`932c5e25`), plus `Object.getPrototypeOf(...) === Object.prototype` on the `__proto__` maps and `Object.hasOwn(..., "prototype") === false`.
- [x] PR #307(2) favorites: optionally comment in recordFrecencyUse whether reserved-name keys (__proto__/constructor/prototype) can ever be real emoji/sticker keys — landed in PR #336 (`932c5e25`).
- [x] PR #307(3) favorites: pre-existing — consider rejecting far-future timestamps in recentUseAgeDays — decided in PR #336 (`932c5e25`) to keep the `Math.max(0, ...)` clamp (tolerates minor client clock skew and preserves snowflake/uint64-scale ids from other clients, deliberately pinned in `favorites.test.ts`) and documented at `recentUseAgeDays`.
- [x] PR #307(4) favorites: nit — readability of the existing as unknown as freq cast in recordFrecencyUse — landed in PR #336 (`932c5e25`) via typed `isPlainObject` overload.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
All 4 PR #307 review-low items resolved in PR #336 (932c5e25): extended unsafe-key pins in favorites.test.ts, documented reserved key domain in recordFrecencyUse and future-timestamp clamp in recentUseAgeDays, and added typed isPlainObject overload to drop the cast.
<!-- SECTION:NOTES:END -->
