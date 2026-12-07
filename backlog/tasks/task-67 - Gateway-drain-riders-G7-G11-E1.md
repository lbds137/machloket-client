---
id: TASK-67
title: Gateway drain riders (G7/G11/E1)
status: Done
assignee: []
created_date: '2026-11-19T22:21:00Z'
updated_date: '2026-12-07T01:23:00Z'
labels:
  - gateway
  - deferred
dependencies: []
priority: medium
ordinal: 900
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
- G7: the wsCodesRetry whitelist lacks op 9 + 4004/4006 (the server's session-remove close gives up instead of re-identifying; 4004 shows generic text) — accidentally right today (those paths revoke the token); fix = a terminal blacklist. The resume test asserts the client's own close code, not the event's.
- G11: RESUMED resets errorBackoff (guard it when RESUMED gets its guard — benign today); the G11a never-settles window extends to drops-while-gottenReady-processes; ephemeral flows must be judged on the invoker's websocket view, never channel REST (by design).
- Stuck-reconnect: the splash sits on "reconnecting" with no retry scheduled — schedule the retry independently of the lookup (or time-box it) + catch. Trigger: next close-handler touch or a stuck-reconnect report.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-06 (PR #274, commit 7a7d4977): G11 stale RESUMED guard (including errorBackoff reset) and stuck-reconnect (schedule retry timer before bounded recoverBadDomain() lookup, catch errors, ignore late answers, guard single-label hosts) landed. Remaining: G7 (4006 / terminal blacklist + resume-test event close code assertion) and G11a drops-while-gottenReady-processes residual.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Completed in PR #274 (7a7d4977: G11 stale RESUMED guard + stuck-reconnect retry timer) and PR #278 (e3c326fe: G7 terminal close blacklist wsCodesTerminal, wsCodesDropSession for 4006/4007/4009, op 9 invalidSessionClose + RESUME-only backoff reset, closeGateway(4006) e2e coverage; G11a one-shot onFirstReady boot handoff inside Localuser.init() with initInFlight and swapped guards; plus PR #274 and #269 #5 carried lows).
<!-- SECTION:FINAL_SUMMARY:END -->
