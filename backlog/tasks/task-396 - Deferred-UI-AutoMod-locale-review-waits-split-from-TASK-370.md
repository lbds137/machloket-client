---
id: TASK-396
title: Deferred UI/AutoMod/locale review waits (split from TASK-370)
status: Deferred
assignee: []
created_date: '2026-12-28T04:38:07Z'
updated_date: '2026-12-28T15:11:28Z'
labels:
  - review-lows
  - ui
dependencies: []
priority: low
type: chore
ordinal: 320960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
External waits split from closed TASK-370 (PR #537), each with its promotion trigger:

- Dead old home keys in cs/es/fr/nl.json (PR #512): trigger = next translatewiki locale sync.
- Client-side AutoMod rule name length limit & exempt role/channel count caps (PR #526): trigger = server publishes/enforces those caps.
- MACHLOKET_SERVER_CONTRACT check for GET auto-moderation/rules mock (PR #526): trigger = next local contract sweep against server checkout.
- Opt-in real-server tier run (npm run test:e2e:real) with a TOTP account on change-password & change-email (PR #509): trigger = next local real-server e2e run.
- Hosted-build e2e coverage for hidden #instanceSection (PR #512) and WebKit slide-in spill check for desktop #sideContainDiv overflow: visible (PR #522): trigger = next hosted/WebKit visual sweep.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-28 (split from closed TASK-365, PR #539): (1) visually check .muteOptDiv overlap over mute button on a phone (PR #531); (2) manually check scroll position during one-time media redraw on a long channel (PR #533). Trigger for both = next phone/visual sweep.

2026-12-28 (split from closed TASK-373, PR #540): dead login.explorerNotice in translatewiki-managed cs/es/fr/nl.json (PR #534). Trigger = next translatewiki locale sync.

2026-12-28: dropped orphaned spacebar-explorer-int.webp bullet (deleted in PR #547, 97768d2c, with owner approval).
<!-- SECTION:NOTES:END -->
