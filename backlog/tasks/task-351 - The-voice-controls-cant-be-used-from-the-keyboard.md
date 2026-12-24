---
id: TASK-351
title: The voice controls can't be used from the keyboard
status: To Do
assignee: []
created_date: '2026-12-24T19:24:34Z'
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
