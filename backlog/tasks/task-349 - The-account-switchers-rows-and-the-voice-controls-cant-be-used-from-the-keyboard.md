---
id: TASK-349
title: >-
  The account switcher's rows and the voice controls can't be used from the
  keyboard
status: Done
assignee: []
created_date: '2026-12-24T18:49:41Z'
updated_date: '2026-12-24T19:45:14Z'
labels:
  - accessibility
dependencies: []
priority: medium
type: bug
ordinal: 273960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found while doing TASK-326, read from the code. The rows in utils/switcher.ts are plain divs with a click, so Tab only reaches their log-out buttons and an account can't be picked by key. The microphone, microphone-choice and call buttons in Channel.setUpVoiceArea are plain divs too (voice is hidden at launch, so the switcher comes first). Use actAsButton or real buttons with names, then open their menus with enterMenu when a key opened them.
<!-- SECTION:DESCRIPTION:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
The switcher half shipped in PR #458 (c451e03f), with the same fix for the account pickers of the template and bot invite pages. The voice controls are TASK-351.
<!-- SECTION:FINAL_SUMMARY:END -->
