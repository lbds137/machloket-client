---
id: TASK-193
title: 'Dark-Accent theme: soft text and connectors fail contrast with bright accents'
status: Done
assignee: []
created_date: '2026-11-29T08:24:00Z'
updated_date: '2026-12-06T19:59:00Z'
labels:
  - accessibility
  - ui
dependencies: []
priority: medium
ordinal: 124920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found during TASK-191 (luminance math, scratch model in the PR). Dark-Accent derives --primary-bg as color-mix(#3f3f3f 65%, accent), and --primary-text-soft is #ebebebb8. With a bright accent the page itself turns light: soft text measures 2.43:1 (#ffffff), 2.52:1 (#ffff00), 2.74:1 (#00ffff), 2.87:1 (#00ff00) against --primary-bg, under the 4.5:1 text floor, and even --primary-text is only 3.21-4.07:1. The reply spine (--reply-line, 85% of soft) is capped below 3:1 there because it can never beat soft text. The default accent #5865F2 passes (spine 3.23:1 at its tightest backdrop). Fix shape is open: clamp the accent's lightness in the mix, or switch soft/primary text to a dark ink when the derived bg is light (contrast-color() or a JS-side luminance check where the accent is applied, localuser.ts / utils.ts setProperty --accent-color).
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Shipped in PR #251 (c227cf53, 2026-12-02); backlog status closed 2026-12-06 alongside TASK-197/198 close-out.
<!-- SECTION:NOTES:END -->
