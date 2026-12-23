---
id: TASK-311
title: >-
  The phone layout's member list and search can't be opened or closed from the
  keyboard
status: Done
assignee: []
created_date: '2026-12-23T14:38:59Z'
updated_date: '2026-12-23T15:28:31Z'
labels: []
dependencies: []
priority: medium
ordinal: 235960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The channel's name, the header's arrow and the search view's back arrow have no tab stop or key handling, and Escape closes neither view. Since TASK-302 these views also serve a narrow window on a computer, and a page zoomed in far enough to be 600 CSS px wide or less. Make them buttons (or give them the same behaviour) and let Escape close the view. From the review of TASK-302.
<!-- SECTION:DESCRIPTION:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
The channel's name, the header's arrow, the magnifier and the search view's buttons work from the keyboard, Escape closes either view, and Tab skips what a view covers. Leftovers: TASK-312.
<!-- SECTION:FINAL_SUMMARY:END -->
