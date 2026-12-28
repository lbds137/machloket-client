---
id: TASK-39
title: invite.html hardcoded English
status: Done
assignee: []
created_date: '2026-11-19T22:20:00Z'
updated_date: '2026-12-28T07:52:02Z'
labels:
  - i18n
  - deferred
dependencies: []
priority: low
ordinal: 600
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
invite.html:33 "Accept Invite" is hardcoded (invite.ts sets it only on the no-account branch); the og:title/og:description/description metas name the fork-era guild. Trigger: the server-vs-guild copy pass or the next i18n touch.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-28 (card audit): Already covered by e663ba9b (invite.html:35 empty hidden #AcceptInvite filled by invite.ts:92-95 after I18n.done) and 5f3a3c10/a19cfbc6 (TASK-381, PR #512; invite.html:8-10 metas now say Machloket Invite / server on Machloket).
<!-- SECTION:NOTES:END -->
