---
id: TASK-327
title: Poll result bars and picked forum tags are hard to read
status: Done
assignee: []
created_date: '2026-12-23T23:40:03Z'
updated_date: '2026-12-24T14:07:01Z'
labels: []
dependencies: []
priority: medium
ordinal: 251960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found in the review of TASK-319, which fixed the other labels on coloured fills. Ratios computed from the CSS, 2026-12-23, not measured in a browser; 4.5:1 is the minimum for text.

- Poll results (message.ts, the .answerArea gradient): the answer and its count sit on plain --green, about 3:1 on Dark and 1.2:1 on Fuzzy. The text crosses the edge of the bar, so one colour has to read on both sides of it.
- A picked tag on a new forum post (style.css, .forumTagSelect .selected, and .forumTag): yellow under light text, about 1.1:1 on Dark. Only the colour says it is picked, and the tag is a div with a click handler: check that it works by keyboard and says its state.

Extend themeAccentContrast.test.ts to both, red first.
<!-- SECTION:DESCRIPTION:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Shipped in PR #456 (2026-12-24): poll rows in the theme's colours with a sharp bar, forum tags as buttons with a check mark and aria-pressed, focus kept on a picked filter. Text and bars measured at AA on all seven themes.
<!-- SECTION:FINAL_SUMMARY:END -->
