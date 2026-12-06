---
id: TASK-222
title: A GIF whose video fails to load leaves an empty box with the link text hidden
status: Done
assignee: []
created_date: '2026-12-06T13:03:00Z'
updated_date: '2026-12-06T20:38:00Z'
labels:
  - bug
  - embeds
dependencies: []
priority: medium
ordinal: 153920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
From PR #264 claude-review finding 2. generateGifv (src/webpage/embed.ts) hides the link text as soon as a valid http(s) video URL exists, but if the video then fails at the network (404, unsupported codec, CDN refusal) and there is no poster, the message shows an empty box: the same symptom as TASK-214, reached via the network instead of the JSON. Fix shape: a one-shot 'error' listener on the video that swaps in generateImage() when a still exists, else restores the link text. Red-first test: dispatch an error event on the rendered video and assert the still or the link text appears.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-06: Fixed in PR #272 (merged on main at 0ed8decf; Claude Code Review PASS; cloud-test task222-0d43c63eec-20261206T201748Z 298/298 files, 2972/2972 unit tests). Also folded PR #266 lows #1-3 and TASK-214 r1 lows #1-2; PR #272 lows #1-5 recorded in docs/local/carried-lows.md.
<!-- SECTION:NOTES:END -->
