---
id: TASK-390
title: Render AutoMod alert messages (type 24) as moderation notices
status: To Do
assignee: []
created_date: '2026-12-27T18:56:30Z'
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
