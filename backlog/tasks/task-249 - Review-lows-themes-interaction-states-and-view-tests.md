---
id: TASK-249
title: 'Review lows: themes, interaction states and view tests'
status: Done
assignee: []
created_date: '2026-12-17T21:20:55Z'
updated_date: '2026-12-20T10:08:02Z'
labels:
  - review-lows
dependencies: []
priority: low
ordinal: 180920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Leftovers from reviews of merged PRs, read against main on 2026-12-17 (carried-lows.md triage). Evidence in brackets. A PR touching the area takes any line; tick with the PR number or the decline reason.

- [x] #236 view tests: the same-channel-jump guard indexes navStates[0], not navStates[before] or .at(-1) — works while before is 0, silently checks the wrong entry if a setup step ever records a navigation first (PR #340).
- [x] #236 view tests: optional post-landed() short window as an overshoot catch for late extra landings (PR #340).
- [x] #236 view tests: afterEach rejecting a leftover open view or marker state in BOTH view-test files, so pollution fails at the test that caused it (PR #340).
- [x] PR #324(1) style.css: narrow the global button:not(.channelbutton):not(.contextbutton):active:enabled press-scale (public/style.css) via :where(...) or an opt-in class, or add the full-width rows (.switchtable, .oauthAccountOption, .accountSwitcher .logoutButton, .inboxTab) to the exemption (PR #340 — zero-specificity `:where(button:not(...):active:enabled)` plus row/tab exemptions and valid `:where(input)::file-selector-button:active`).
- [x] PR #324(2) style.css: refine :has(:focus-visible) to exclude editable targets — :has(:focus-visible:not(input, textarea, [contenteditable])) — or document in docs/design/interaction-states.md that keeping an edited row highlighted is intentional (PR #340 — documented intentional highlight retention in `docs/design/interaction-states.md`).
- [x] PR #324(3) contextmenu: use event.detail === 0 instead of x === 0 && y === 0 in LayeredEvent to detect keyboard activation (PR #340 — `mouse.type === "click" && mouse.detail === 0`, keeping `(0, 0)` for `contextmenu` so mouse right-clicks with `detail === 0` stay cursor-positioned).
- [x] PR #324(4) style: hide clipped #gifTB/#stickerTB from mobile Tab order when the width: 0 collapse is active (PR #340 — `visibility: hidden` with `transition: width 0.2s, visibility 0s linear 0.2s` on mobile `.outerTypeBox:not(.noConent) #buttonCol`).
- [x] PR #324(5) docs: list #user-actions > * and #settings under the legacy-span follow-ups in docs/design/interaction-states.md (PR #340).
- [x] PR #324(6) tests: tighten the replying + hover backdrop to read .replying:hover computed color-mix rather than compositing resting .replying over --primary-hover, and the hovered-timestamp backdrop in interactionStates.test.ts likewise for translucent themes (PR #340).
- [x] PR #324(7) tests: drop :focus-within from the accepted parity candidates in interactionStates.test.ts to match docs/design/interaction-states.md (PR #340).
- [x] PR #325(3) tests: optional unit pins for gottenReady and loadGuild calling clearChannelFocus (PR #340).
- [x] PR #325(2) localuser: reword the stale keepWaitingFiles doc comment (PR #340).
<!-- SECTION:DESCRIPTION:END -->
