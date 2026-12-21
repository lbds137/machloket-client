---
id: TASK-257
title: Refresh 3 drifted Deck-local chromium-phone screenshot baselines
status: To Do
assignee: []
created_date: '2026-12-21T01:11:00Z'
labels:
  - e2e
dependencies: []
priority: low
ordinal: 188920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Local playwright run on main (2026-12-20, after fca77d81 / 72a8fe0f while cloud-test ran under CI=1 skipping pinShot) failed 3 chromium-phone screenshot baselines: e2e/modal-validation.spec.ts (modal-errors.png, 2900 px on Submit button), e2e/notify-bar.spec.ts (notify-bar.png, 3 px on close icon), e2e/slash-perms.spec.ts (slash-popup.png, 306 px on top border). Inspect actual vs expected PNGs and refresh baselines if intentional.
<!-- SECTION:DESCRIPTION:END -->
