---
id: TASK-227
title: >-
  Non-Dark-Accent themes & accent badges fail AA/3:1 contrast (.bot, --focus,
  --mention, --message-jump-bg, Light soft text, --accent-text)
status: Done
assignee: []
created_date: '2026-12-06T19:59:00Z'
updated_date: '2026-12-22T07:17:37Z'
labels:
  - accessibility
  - themes
dependencies: []
priority: medium
ordinal: 158920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found during PR #271 (TASK-197/198) cross-theme accessibility audit (2026-12-06, out of scope for the Dark-Accent ruling). Measured at default accent #5865F2: (1) Dark: --focus on --primary-bg = 2.75:1 (<3:1), hovered .mentionMD = 4.24:1 (<4.5:1); (2) WHITE: soft text on --message-jump-bg = 4.38:1 (<4.5:1), hovered .mentionMD = 2.61:1 (<4.5:1); (3) Light: --primary-text-soft on --primary-bg = 4.40:1 (<4.5:1), on --message-jump-bg = 3.79:1, --focus on --primary-bg = 2.13:1 (<3:1); (4) arbitrary user accents break body's raw --focus/--mention/--message-jump-bg across all 5 non-Dark-Accent themes (e.g. #000000 on Onyx/Dark or #ffffff on WHITE gives 1.0:1 focus ring); (5) .bot badge (src/webpage/public/style.css:4197) paints color-mix(in srgb, var(--accent-color) 75%, transparent) behind --primary-text-prominent (~1.2:1 at #ffffff in Dark-Accent, 4.44:1 at #5865F2); (6) .gifProviderTabs button.active (src/webpage/public/style.css:8046-8047) sets background: var(--accent-color) and references undefined var(--accent-text). Theme colours are user-visible: promote when Lila rules on bending non-Dark-Accent themes or the next theme/accessibility pass starts.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Lila 12-22: smallest shift. --focus and the accent under text (--accent-backdrop) are limited by luminance per theme, so any accent passes; links/soft text moved in Dark, no-theme, WHITE, Light. Bot badge and the active GIF tab share --accent-label-bg. Floors held by themeAccentContrast.test.ts.
<!-- SECTION:NOTES:END -->
