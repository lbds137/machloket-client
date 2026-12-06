---
id: TASK-197
title: >-
  Dark-Accent at its default accent fails WCAG AA composited (soft text 4.38,
  links 3.77, jump flash 4.00)
status: Done
assignee: []
created_date: '2026-12-02T21:49:00Z'
updated_date: '2026-12-06T19:59:00Z'
labels: []
dependencies: []
priority: medium
ordinal: 128920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Measured at the default accent #5865F2 through the real CSS engine, composited over their backdrops (TASK-193 implementation probe, driver-verified in the scratch logs): --primary-text-soft (alpha .72) vs --primary-bg = 4.383:1; --link vs --primary-bg = 3.767:1; soft text on the --message-jump-bg row = 4.001:1. All three are below the 4.5:1 AA text floor and all are PRE-EXISTING on main - untouched by TASK-193 because the look-pin forbids changing the default accent's look. The task-193 body's 6.736 soft-text figure ignored the soft text's alpha (compositing is what the screen shows). Fixing any of these bends the default theme's appearance: the owner decides whether the default look bends for AA (a soft-text alpha bump, a link-color change, a jump-row tint). Promote when: Lila rules on the default look, or a Dark-Accent theme pass starts.

Review round additions (fable FAIL round, N2/N3): --link's raw-mix result is also under floor at some NON-default accents (4.244:1 at #5800f2) - same link-mix class, same owner call. And the FOCUS RING (--focus, raw accent) on --primary-bg measures 1.743:1 at the default (1.44 at #000000) - the 3:1 component floor for meaningful graphics (WCAG 1.4.11), pre-existing, not covered by any filed task before this one.

RULED (Lila, 2026-12-02, via the session's ask): BEND THE DEFAULT LOOK FOR AA — smallest bends that clear each floor (soft-text alpha to reach 4.5:1, link mix adjusted, jump-row tint, focus ring to a mix hitting the 3:1 component floor). The look-pin exception is owner-granted for exactly these surfaces. Implementation rides the next Dark-Accent/theme PR.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Shipped in PR #271 (1cb54f15, 2026-12-06): raised --primary-text-soft (#ebebebcc), --link (#9ce6ff 85%), --message-jump-bg (15% --accent-mix), --focus (60% #fff + raw accent, plus style.css focus rules), pinned across 7 accents in darkThemeContrast.test.ts. Severe protanopia (1.0) dip of 4.44 on peak 1.3s jump flash at #5865F2 accepted as-is under smallest-bends ruling (normal 4.64, D 4.76, T 4.54).
<!-- SECTION:NOTES:END -->
