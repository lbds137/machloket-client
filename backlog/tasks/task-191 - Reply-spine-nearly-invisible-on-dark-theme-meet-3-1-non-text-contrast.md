---
id: TASK-191
title: 'Reply spine nearly invisible on dark theme: meet 3:1 non-text contrast'
status: Done
assignee: []
created_date: '2026-11-29T06:23:00Z'
updated_date: '2026-11-29T08:24:00Z'
labels:
  - accessibility
  - ui
dependencies: []
priority: medium
ordinal: 122920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Lila 11-28: the reply spine (the connector from the avatar to the replied-to line above a reply) is nearly invisible on the dark theme. Bring it to WCAG 1.4.11 non-text contrast (>= 3:1 against the message background) in both themes, and verify by luminance math or a CVD simulation per seyag:accessibility. Locate the spine's CSS rule at unit time (grep the reply-preview / replyline styles).
<!-- SECTION:DESCRIPTION:END -->
