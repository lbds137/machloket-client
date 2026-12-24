---
id: TASK-324
title: e2e - a new session can ask for a forwarded message the mock doesn't answer
status: Done
assignee: []
created_date: '2026-12-23T21:46:28Z'
updated_date: '2026-12-24T07:42:29Z'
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

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
12-24: explained and fixed in the test. Its second channel copied #general's last_message_id, and messages are kept in one store for all channels, so opening it asked for #general's message in the wrong channel. Reproduced in 7 of 36 probe cases. A real server gives each channel its own id, so a real client does not ask this.
<!-- SECTION:NOTES:END -->
