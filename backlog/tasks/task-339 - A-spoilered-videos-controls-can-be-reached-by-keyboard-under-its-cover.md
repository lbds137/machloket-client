---
id: TASK-339
title: A spoilered video's controls can be reached by keyboard under its cover
status: Done
assignee: []
created_date: '2026-12-24T07:42:27Z'
updated_date: '2026-12-24T11:02:56Z'
labels:
  - accessibility
dependencies: []
priority: low
type: bug
ordinal: 263960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
src/webpage/file.ts, video branch: the cover is laid over the video, but Tab still reaches the player's own controls before the spoiler is revealed. Files and sounds were fixed with TASK-318 (visibility hidden under the cover); a video needs its blurred picture kept, so use inert, as pictures do. From code reading; not run.
<!-- SECTION:DESCRIPTION:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Shipped in PR #452 (3d48f332).
<!-- SECTION:FINAL_SUMMARY:END -->
