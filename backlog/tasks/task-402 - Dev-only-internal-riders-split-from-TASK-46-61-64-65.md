---
id: TASK-402
title: Dev-only internal riders (split from TASK-46, 61, 64, 65)
status: Done
assignee: []
created_date: '2026-12-28T10:21:57Z'
updated_date: '2026-12-28T13:28:01Z'
labels:
  - chore
dependencies: []
priority: low
type: chore
ordinal: 326960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Non-user-visible dev/test riders consolidated from closed TASK-46, TASK-61, TASK-64, and TASK-65 (PR #543, 9beeebd5):

- From TASK-65: extra genOnboard GET; templatePage.test.ts:68-73 saved !== null; focus() .catch(); composerRestore.test.ts:151-169 strip assert; file-picker mid-reconnect edge case; createguildHTML drag listeners; backup-codes spec riders; Form first try omitting cached MFA token; wave-2 test riders.
- From TASK-64: 2 bare .json() at channel.ts:1178 and 5243; forumSearch .catch().
- From TASK-61: (g) instancefetch awaits I18n.done (trigger: I18n error-path fix).
- From TASK-46: (d) detached scroller 100ms poll; (g) refused first send topid reset.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Resolved in PR #546 (merged 71c7a845, 2026-12-28). Implemented: TASK-65 riders (eliminated extra genOnboard GET on welcome-screen disable/enable with enabled:boolean PATCH shape guard + Array.isArray guard in genOnboard; templatePage.test.ts saved!==null; focus()/pollTargetId guards + .catch(console.error); composerRestore.test.ts putBack===false & attachment-strip assert; createguildHTML/coatDropDiv on* drag handlers; e2e/backup-codes.spec.ts title/warning/removeElm; Form sends non-empty cached MFA token on first try & clears stale token on 60003 before prompting once + mfaRetry origin comment; silentCalls.test.ts + gatewayWatchdog.test.ts wave-2 riders), TASK-64 riders (2 bare .json() guards in fetchPinnedMessages/uploadFile; forumSearch + 7 unawaited refilter() .catch), TASK-46 riders ((d) detached scroller poll deduped/capped 50x100ms/.catch + abandoned build infinite.delete?.().catch; (g) Message.deleteEvent resets topid only when !prev, keeping grabBefore(prev) working). Already covered: TASK-61g instancefetch awaits I18n.done (049c77d2, src/webpage/i18n.ts:47-66); TASK-65 gottenReady->clearChannelFocus->keepWaitingFiles ordering (aab2be50, src/webpage/localuserKeptFiles.test.ts:246). Ruled out: attachment landing mid-READY-teardown window (sub-ms, virtually unreachable); backup-codes regen password-as-key (server-bounded key contract, src/webpage/localuser.ts:5348).
<!-- SECTION:NOTES:END -->
