---
id: TASK-246
title: 'Review lows: gateway deep links and ended-account routing'
status: Done
assignee: []
created_date: '2026-12-17T21:20:32Z'
updated_date: '2026-12-20T08:49:48Z'
labels:
  - review-lows
dependencies: []
priority: low
ordinal: 177920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Leftovers from reviews of merged PRs, read against main on 2026-12-17 (carried-lows.md triage). Evidence in brackets. A PR touching the area takes any line; tick with the PR number or the decline reason.

- [x] PR #278(1) gatewayResume.test: add a unit test for op 9 -> close 1006 (transport drop after invalid session) routing to the backoff path (PR #338 `f61ab666`).
- [x] PR #278(2) localuser: keep production openResolvedGuild aligned with the frozen mobile layout const — inject or stub for tests instead of the live isMobile() call (PR #338 `f61ab666`: `Localuser.prototype.isMobileLayout()` returning `mobile`, stubbed in tests).
- [x] PR #278(3) localuser: reconsider the 15 s lapse rewriting a deliberate deep link to /channels/@me, or gate it on guild streaming completion (declined in PR #338 `f61ab666`: Spacebar sends `READY` with `guilds: []` and streams `GUILD_CREATE` with no expected guild count or end-of-stream sentinel, so stream-completion gating is impossible; keeping the 15 s lapse rewrite cleans up dead/inaccessible guild URLs to match the `@me` view).
- [x] PR #278(4) localuser: document or guard init() running on RESUMED while an interrupted gottenReady is still building guildids (PR #338 `f61ab666`: documented `await I18n.done` is the only yield in `gottenReady()`, added `readyInFlight` + synchronous `retryWs` stale-socket guard in `socketClosed` fast-retry `.then()`, and unit tests).
- [x] PR #278(5) localuser: add a one-line comment on the second clearPendingUrlGuild immediately before this.pendingUrlGuild = pending in resolveUrl explaining why it is needed across the await fallback.loadChannel yield (PR #338 `f61ab666`).
- [x] D8 slice-2 r3 L5 index: the /channels boot refusal returns after routeToLoginOnce() with the loading screen still up until nav completes (declined/documented in PR #338 `f61ab666`: `#loading` intentionally stays up until `/login` replaces the page, matching `showAccountSwitcher`, so an uninitialized app shell does not flash).
<!-- SECTION:DESCRIPTION:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Closed in PR #338 (`f61ab666`): added `op 9 -> close 1006` backoff coverage in `gatewayResume.test.ts`, aligned `openResolvedGuild` with the boot-frozen `mobile` const via `isMobileLayout()`, documented and guarded `gottenReady()` vs fast-retry `RESUMED` with `readyInFlight` + synchronous `retryWs` checks, added the interleaved-`resolveUrl` comment on the second `clearPendingUrlGuild()`, documented why `#loading` stays up on `/channels` boot refusal, and declined removing the 15 s lapse rewrite because Spacebar provides no guild-stream completion marker. Also folded PR #331 carried lows `L115` and `L117`.
<!-- SECTION:FINAL_SUMMARY:END -->
