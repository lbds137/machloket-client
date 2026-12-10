---
id: TASK-218
title: 'Reply/one-line preview: an angle-bracket link renders as an empty anchor'
status: Done
assignee: []
created_date: '2026-12-05T17:06:00Z'
updated_date: '2026-12-10T20:25:00Z'
labels:
  - markdown
  - ui
dependencies: []
priority: low
ordinal: 149920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: cloud ultrareview 2026-12-05 (main 26903abe); code-read confirmed on main, not runtime-reproduced.

markdown.ts angle-bracket link branch (~842-854): a.textContent is set only inside if (!stdsize), but the <a> is appended either way, so <https://example.com> vanishes from stdsize contexts (reply previews). The bare-URL autolink path (~691) sets textContent = build before its stdsize check. Fix: set a.textContent = build before the if, as the autolink path does.
<!-- SECTION:DESCRIPTION:END -->
