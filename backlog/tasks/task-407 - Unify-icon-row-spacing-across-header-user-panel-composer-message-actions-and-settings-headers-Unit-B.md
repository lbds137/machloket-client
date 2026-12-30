---
id: TASK-407
title: >-
  Unify icon row spacing across header, user panel, composer, message actions,
  and settings headers (Unit B)
status: Done
assignee: []
created_date: '2026-12-30T06:23:48Z'
updated_date: '2026-12-30T13:27:25Z'
labels:
  - a11y
  - render
dependencies: []
priority: medium
ordinal: 329980
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Unit B icon-spacing slice (separate small draft PR before Unit A): unify row-owned icon spacing via `--icon-row-gap: 4px` across all five icon rows on desktop (1280) and phone (412): top bar (`.channelnamediv`, including members label, hidden Update button, and inbox count badge), user panel (`#user-actions`), message box (`.outerTypeBox`, `#buttonCol`, `#mobileSend`), message hover actions (`.messageButtons`, `.controls`), and settings/dialog headers (`.settingsHeaderBtns`, `.settingsHeaderActions`). Judge visible distance between drawings; keep same drawn and target size (>= 24 px) per row; keep PR draft until owner approves zoomed before/after screenshots and px table.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Define `--icon-row-gap: 4px` in `src/webpage/themes.css` and route all five icon rows (`.channelnamediv`, `#user-actions`, `.outerTypeBox`/`#buttonCol`, `.messageButtons`/`.controls`, `.settingsHeaderBtns`/`.settingsHeaderActions`) through it with uniform target/drawn sizes (>= 24 px targets) per row.
- [x] #2 Top bar handles closed search (`<= 1000px` and phone `<= 600px`), members label, unhidden `#updateIcon`, and `#inboxCount` badge without overlap or uneven gaps; desktop `.searchBox` margin and phone edge padding do not break row-owned spacing.
- [x] #3 Message box keeps collapsed `#mobileSend` (desktop/empty) and `#buttonCol` (phone typed) free of ghost flex gaps, keeps `#buttonCol` corners unclipped, and updates `sendButton.test.ts` cleanly if `#mobileSend` target grows from 25px to 28px.
- [x] #4 Browser unit test (`src/webpage/iconRowSpacing.test.ts`) fails red-first on `main` and passes after fix, asserting neighbor gaps (target and drawn) differ by `<= 1px` and target/drawn sizes match per row.
- [x] #5 Zoomed before/after screenshots (1280 and 412) and measured px table captured and attached for owner approval before merge (keep PR draft).
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Before/after measurements captured in `BetMidrash-theme` (`docs/local/unitb-icon-spacing-shots/{before,after}/`):

| Row | VP | Target size (before -> after) | Drawn size (before -> after) | Target gaps (before -> after) | Drawn gaps (before -> after) |
| --- | -- | ----------------------------- | ---------------------------- | ----------------------------- | ---------------------------- |
| `topbar-default` | 1280 | `24x24, 211.19x28, 24x24, 24x48` -> `32x32, 192x28, 32x32, 32x32` | `24, 15.36, 24, 24` -> `24, 15.36, 24, 24` | `[0, 0, 0]` -> `[4, 4, 4]` | `[182.83, 13, 0]` -> `[178.64, 14, 12]` |
| `topbar-update-inbox3` | 1280 | `24x24, 211.19x28, 24x24, 24x48, 24x24` -> `32x32, 192x28, 32x32, 32x32, 32x32` | `24, 15.36, 24, 24, 24` -> `24, 15.36, 24, 24, 24` | `[0, 0, 0, 0]` -> `[4, 4, 4, 4]` | `[182.83, 13, 0, 0]` -> `[178.64, 14, 12, 12]` |
| `topbar-default` | 412 | `40x24, 40x32, 40x24` -> `40x40, 40x40, 40x40` | `24, 24, 24` -> `24, 24, 24` | `[0, 0]` -> `[0, 0]` | `[16, 16]` -> `[16, 16]` |
| `topbar-update-inbox3` | 412 | `40x24, 40x32, 40x24, 24x24` -> `40x40, 40x40, 40x40, 40x40` | `24, 24, 24, 24` -> `24, 24, 24, 24` | `[0, 0, 0]` -> `[0, 0, 0]` | `[16, 16, 8]` -> `[16, 16, 16]` |
| `userpanel` | 1280/412 | `34x34, 34x34` -> `32x32, 32x32` | `22, 22` -> `20, 20` | `[0]` -> `[4]` | `[12]` -> `[16]` |
| `composer-empty` | 1280 | `28x28` each -> `28x28` each | `20` each -> `20` each | `[534, 2, 2]` -> `[530, 4, 4]` | `[542, 10, 10]` -> `[538, 12, 12]` |
| `composer-empty` | 412 | `28x28` each -> `28x28` each | `20` each -> `20` each | `[252, 2, 2]` -> `[248, 4, 4]` | `[260, 10, 10]` -> `[256, 12, 12]` |
| `composer-typed` | 412 | `28x28, 28x28, 25x25` -> `28x28, 28x28, 28x28` | `20, 20, 25` -> `20, 20, 20` | `[283, 4]` -> `[280, 4]` | `[291, 8]` -> `[288, 12]` |
| `message-actions` | 1280 | `32x32` each -> `28x28` each | `16` each -> `16` each | `[0, 0, 0]` -> `[4, 4, 4]` | `[16, 16, 16]` -> `[16, 16, 16]` |
| `settings-header` | 1280 | `30.24x30.24, 28x28` -> `32x32, 32x32` | `30.24, 28` -> `24, 24` | `[10.88]` -> `[4]` | `[10.88]` -> `[12]` |
| `settings-header` | 412 | `28x28, 28x28` -> `40x40, 40x40` | `28, 28` -> `24, 24` | `[12]` -> `[4]` | `[12]` -> `[20]` |

Note on phone top bar (`<= 600px`): targets stay `40x40` with `gap: 0` and `8px` right-edge padding so drawn gaps stay equal (`16px`, update icon included) without shrinking tap areas. `#inboxCount` uses a compact `12px` pill (`font-size: 9px`, `padding: 0 3px`) raised to `top: -3px; right: -4px` on desktop/tablet and `top: 1px; right: 0` on phone so single-digit and `+99` counts leave `#inboxM` readable and clear the neighbor icon.

Note on desktop topbar `search->inbox` drawn gap: `14px` vs `12px` because `#searchX` (`15.36px` inside `192px` input box) sits `6px` from the box edge + `4px` flex gap + `4px` inner inset of `#inboxM` inside `32px` button (`6+4+4 = 14`), matching the visual field padding.

Approved by owner (2026-12-30 08:03 EST) after zoomed screenshot review; rebased onto main (ba525787) with zero conflicts.
<!-- SECTION:NOTES:END -->
