---
id: TASK-305
title: The composer's hint text is too faint on some themes
status: To Do
assignee: []
created_date: '2026-12-23T13:34:12Z'
labels: []
dependencies: []
priority: medium
ordinal: 229960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The hint in an empty composer (#typebox:empty:before in src/webpage/public/style.css) is the text colour at opacity 0.5. Measured 2026-12-23 against the composer's background, in a browser: Dark 3.29, Light 3.32, Onyx 4.87, WHITE 2.33, Fuzzy 4.97, Dark-Accent 2.33 to 1. WCAG AA asks 4.5:1 for text, so four of six themes miss it. Fix shape: a colour that meets 4.5:1 on every theme in place of the opacity, with a per-theme test beside the text field ones in darkThemeContrast.test.ts, red first. Check ::placeholder in the same file too (not measured).
<!-- SECTION:DESCRIPTION:END -->
