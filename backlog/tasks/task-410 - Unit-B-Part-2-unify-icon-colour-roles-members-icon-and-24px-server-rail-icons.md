---
id: TASK-410
title: >-
  Unit B Part 2: unify icon colour roles, members icon, and 24px server-rail
  icons
status: Done
assignee: []
created_date: '2027-01-02T02:04:54Z'
updated_date: '2027-01-02T04:40:06Z'
labels:
  - ui
  - a11y
  - themes
dependencies: []
priority: medium
ordinal: 333960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Unify icon colour roles across app chrome via five semantic CSS custom properties (--icon-resting, --icon-hover, --icon-active, --icon-danger, --icon-off), soften the checked desktop Members icon to match sibling top-bar icons with an active pill background, match #settings to #mic in #userdock, and set left server-rail .home .svg-plus and .home .svg-explore to 24px (Option A, keeping --icon colour, 48px touch target, and untouched logo).

Before / after icon audit:
| Surface | Selector | Before | After |
| --- | --- | --- | --- |
| Server rail (create) | .home .svg-plus | 16px, --icon | 24px (Option A), --icon, 48px target |
| Server rail (explore) | .home .svg-explore | 44px, --icon | 24px (Option A), --icon, 48px target |
| Server rail (home logo) | .home .svg-home | 38px, brand vars | unchanged |
| Top bar icons | .headerIconBtn > .svgicon:not(.svg-update) | --primary-text-soft, no icon lift on hover | --icon-resting, hover/focus --icon-hover |
| Top bar search icon | #searchX | --primary-text-soft, no icon lift | --icon-resting, hover/focus --icon-hover |
| Top bar members icon | #memberlisttoggleicon span | checked: --primary-text-prominent (no pill) | --icon-resting + active pill --interactive-hover-bg; hover/focus --icon-hover + --interactive-active-bg |
| Mobile nav toggle | #maintoggleicon span | --primary-text-soft, no icon lift | --icon-resting, hover/focus --icon-hover |
| User panel | #user-actions (#mic, #settings) | #mic --primary-text-soft; #settings --user-info-text | both --icon-resting; hover/focus --icon-hover |
| Composer icons | .composerIconBtn > .svgicon | --primary-text-soft -> --primary-text-prominent | --icon-resting -> --icon-hover |
| Message & media actions | .messageButtons/.controls span.svgicon | --secondary-text-soft -> --secondary-text | --icon-resting -> --icon-hover |
| Settings header | .exitsettings > .svgicon | --primary-text-soft -> --primary-text-prominent | --icon-resting -> --icon-hover |
| Add channel | .addchannel > .svgicon | --primary-text-soft -> --primary-text-prominent | --icon-resting -> --icon-hover |
| Context menu icons | .contextbutton .svgicon | --primary-text-soft, no icon lift | --icon-resting, hover/focus --icon-hover (red -> --icon-danger, blue stays --blue) |
| Danger voice icons | .svg-micmute, .svg-hangup, .svg-stopstream, .svg-novideo | var(--red) | var(--icon-danger) (= var(--red)) |
| Off friend icons | .svg-waitfriend, .svg-hasfriend | opacity: 0.6 | background: var(--icon-off) |
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Five --icon-* tokens defined on body and resolve across all 9 built-in themes
- [ ] #2 .home .svg-plus and .home .svg-explore render at 24x24px inside 48x48px targets with --icon colour; .home .svg-home stays 38x38px
- [ ] #3 Members icon matches Pin/Search/Inbox resting colour with --interactive-hover-bg active pill when checked; #settings matches #mic at rest
- [ ] #4 Unit tests (iconColorsAndRail.test.ts) + CSS source guard pass across all 9 themes and PR #556 r1 L2 is folded
- [ ] #5 Before/after 1280 and 412 screenshots plus zoomed rail/topbar/userdock crops approved by owner
<!-- AC:END -->
