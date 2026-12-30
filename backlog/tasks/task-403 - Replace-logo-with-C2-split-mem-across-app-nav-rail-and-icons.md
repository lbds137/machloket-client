---
id: TASK-403
title: Replace logo with C2 split mem across app, nav rail, and icons
status: Done
assignee: []
created_date: '2026-12-29T23:44:27Z'
updated_date: '2026-12-30T00:36:10Z'
labels: []
dependencies: []
priority: medium
type: enhancement
ordinal: 327960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Replace the interwoven-rings brand artwork with the C2 split mem mark (violet #8B6CF6 left stroke, amber #F5A623 curve, slanted gap at the join, transparent, no masks; used verbatim without redrawing). Split into two assets for two jobs: the transparent mark (brand/mark.svg and public/logo.svg) for splash, 404, landing, login/register, and Settings (Client Info) with no square behind it on any theme (and a one-colour dark treatment on light themes so amber never sits on white at ~2:1); and the tiled icon (brand/icon.svg on #12152A, brand/icon-maskable.svg at 0.8 scale) for favicon, installed-app icons, and social previews. Replace the DMs/home rail button house glyph with the one-colour mark filled by --icon and remove the selected-state rainbow gradient so the pill and rounded square carry selection. Update dev (brand/dev/) Machlakot artwork in red (#E0452C) and amber (#FFB23E) on #170A08, regenerate PNG/ICO/WebP via scripts/brand-icons.sh, and update manifest.json, brand/brand.css, and brand.test.ts.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Transparent split mem mark (brand/mark.svg, logo.svg) renders with no square on splash, 404, landing, login/register, and Settings
- [x] #2 Light and mid-tone themes (WHITE, Light, Dark-Accent) render contrast-checked two-colour variants instead of raw amber on light backgrounds
- [x] #3 Tiled icon (brand/icon.svg on #12152A, maskable at 0.8 scale) regenerates PNG/ICO/WebP; manifest.json and brand.css use #12152A; dev/ uses red #E0452C and amber #FFB23E on #170A08
- [x] #4 Home/DMs nav button uses the two-colour theme-matched split mem mark and drops the selected rainbow gradient
- [x] #5 Draft PR passes CI and review, and real-page screenshots at 1280px and 412px (plus splash, nav idle/selected, favicon) are approved before merge
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Lila approved two-colour mark everywhere (12-29): #8B6CF6/#F5A623 on dark themes and nav, #6A48DC/#A86200 on WHITE, #4020A6/#6E3C00 on Light surfaces, #B29DFF/#F5A623 on Dark-Accent and Light nav.
<!-- SECTION:NOTES:END -->
