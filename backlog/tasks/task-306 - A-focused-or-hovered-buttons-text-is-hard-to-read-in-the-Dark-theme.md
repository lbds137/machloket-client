---
id: TASK-306
title: A focused or hovered button's text is hard to read in the Dark theme
status: To Do
assignee: []
created_date: '2026-12-23T14:18:57Z'
labels: []
dependencies: []
priority: medium
ordinal: 230960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The base button's hover and keyboard-focus background (--button-hover in themes.css, #6b7174) puts the text (#dfdfdf) at a contrast of 3.72; 4.5 is the minimum for text. At rest it is 5.77. Measured on the question a report asks (TASK-304), but the rule is every plain button's. Measure the other themes too, and pin it in darkThemeContrast.test.ts.
<!-- SECTION:DESCRIPTION:END -->
