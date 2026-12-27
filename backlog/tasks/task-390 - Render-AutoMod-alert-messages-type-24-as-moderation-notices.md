---
id: TASK-390
title: Render AutoMod alert messages (type 24) as moderation notices
status: Done
assignee: []
created_date: '2026-12-27T18:56:30Z'
updated_date: '2026-12-27T21:13:42Z'
labels:
  - moderation
  - messages
  - u-api
dependencies: []
priority: high
ordinal: 314960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Render message type 24 (AutoMod alert) as a moderation notice ('AutoMod blocked a message from X in #channel') rather than a message posted by the offending member. Trust only message type 24 (not embed type alone). Read embed description and string fields (rule_name, channel_id, decision_id, keyword, keyword_matched_content, optional flagged_message_id, optional timeout_duration, decision_outcome). Only members with MANAGE_MESSAGES may delete type 24 messages (including the author); nobody can edit them (server refuses 400 code 50021). Also ensure 429 on an edit/thread rename matched by a rule surfaces cleanly. Due 2027-01-09 (before 2027-01-11 launch).
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-27: Merged PR #528 (e63213b3). Review rounds: 3 (r1 BLOCK 2M/5L, r2 PASS 0M/3L, r3 PASS 0M/3L). First cloud run red (missing MANAGE_MESSAGES bit in mock PERM_BITS); task390r2/r3/r4 green. Fixed WebKit hang from oldest-first fixture ordering in e2e/automod.spec.ts. Remaining r3 lows recorded on TASK-370.
<!-- SECTION:NOTES:END -->
