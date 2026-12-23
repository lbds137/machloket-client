---
id: TASK-324
title: e2e - a new session can ask for a forwarded message the mock doesn't answer
status: To Do
assignee: []
created_date: '2026-12-23T21:46:28Z'
labels: []
dependencies: []
priority: low
type: bug
ordinal: 248960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
composer-attachments.spec.ts, 'files picked before a new session still join their channel's draft', failed twice in full cloud runs on 2026-12-23 (once before PR #434) and passed in the others. In the run read closely, the fixture stopped it for an unanswered GET of the message MOCK_FORWARD_MESSAGE_ID in the first channel. Not reproduced locally. Find what asks for that message after a new session, and whether a real client asks for it needlessly.
<!-- SECTION:DESCRIPTION:END -->
