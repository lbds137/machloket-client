---
id: TASK-351
title: The voice controls can't be used from the keyboard
status: Done
assignee: []
created_date: '2026-12-24T19:24:34Z'
updated_date: '2026-12-27T22:57:35Z'
labels:
  - accessibility
dependencies: []
references:
  - TASK-349
priority: low
type: bug
ordinal: 275960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Split from TASK-349, whose switcher half has its own PR. Read from the code: in Channel.setUpVoiceArea (channel.ts) the microphone, microphone-choice, video, stream, call and chat controls are plain divs with a click and only an icon, so they need a name as well as a button role. The microphone-choice control sits inside the microphone one: two buttons can't nest, so they become siblings. Most of the names don't exist in translations/en.json yet. Open the microphone menu with enterMenu when a key opened it. Voice is hidden at launch, so this can wait until it is shown.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-27 (PR #531, 4afd900b): Converted voice controls in Channel.setUpVoiceArea and Localuser.changeVCStatus to native labeled buttons with aria-pressed/aria-expanded/aria-controls, unnested muteOptDiv, wired keyboard enterMenu + Contextmenu.onClose + stale micMenuSeq guard, folded PR #427/#429 carried lows, and added voiceControlsKeys.test.ts. Review: 1 round PASS (0M/5L); lows logged on TASK-365.
<!-- SECTION:NOTES:END -->
