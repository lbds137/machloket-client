---
id: TASK-249
title: 'Review lows: themes, interaction states and view tests'
status: To Do
assignee: []
created_date: '2026-12-17T21:20:55Z'
labels:
  - review-lows
dependencies: []
priority: low
ordinal: 180920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Leftovers from reviews of merged PRs, read against main on 2026-12-17 (carried-lows.md triage). Evidence in brackets. A PR touching the area takes any line; tick with the PR number or the decline reason.

- [ ] #236 view tests: the same-channel-jump guard indexes navStates[0], not navStates[before] or .at(-1) — works while before is 0, silently checks the wrong entry if a setup step ever records a navigation first (membersView.test.ts:324, :354, :410 and searchView.test.ts:298, :336, :383 — all six verified).
- [ ] #236 view tests: optional post-landed() short window as an overshoot catch for late extra landings (membersView.test.ts:317 region lands and asserts immediately — verified absent).
- [ ] #236 view tests: afterEach rejecting a leftover open view or marker state in BOTH view-test files, so pollution fails at the test that caused it (neither file has an afterEach — verified).
- [ ] PR #324(1) style.css: narrow the global button:not(.channelbutton):not(.contextbutton):active:enabled press-scale (public/style.css) via :where(...) or an opt-in class, or add the full-width rows (.switchtable, .oauthAccountOption, .accountSwitcher .logoutButton, .inboxTab) to the exemption (rule verified present).
- [ ] PR #324(2) style.css: refine :has(:focus-visible) to exclude editable targets — :has(:focus-visible:not(input, textarea, [contenteditable])) — or document in docs/design/interaction-states.md that keeping an edited row highlighted is intentional (current sites: style.css:664 voiceUsers, :1454 messageimgdiv, :3396/:3402 servernoti).
- [ ] PR #324(3) contextmenu: use event.detail === 0 instead of x === 0 && y === 0 in LayeredEvent to detect keyboard activation (contextmenu.ts:264 — verified).
- [ ] PR #324(4) style: hide clipped #gifTB/#stickerTB from mobile Tab order when the width: 0 collapse is active (e.g. visibility: hidden with a transition delay) (not confirmed: the selectors are not in public/style.css — locate them first).
- [ ] PR #324(5) docs: list #user-actions > * and #settings under the legacy-span follow-ups in docs/design/interaction-states.md (they appear in the examples line at :23, not under follow-ups — verified).
- [ ] PR #324(6) tests: tighten the replying + hover backdrop to read .replying:hover computed color-mix rather than compositing resting .replying over --primary-hover (darkThemeContrast.test.ts:124-131, :356-367 — verified compositing), and the hovered-timestamp backdrop in interactionStates.test.ts likewise for translucent themes.
- [ ] PR #324(7) tests: drop :focus-within from the accepted parity candidates in interactionStates.test.ts to match docs/design/interaction-states.md (the :hover -> :focus-within transform at :390 — verified).
- [ ] PR #325(3) tests: optional unit pins for gottenReady and loadGuild calling clearChannelFocus (already covered at e2e tier; localuserKeptFiles.test.ts:110 covers the method itself — verified no caller pins).
- [ ] PR #325(2) localuser: reword the stale keepWaitingFiles doc comment (every caller now runs clearChannelFocus() first, so collectBox has already moved composer files back) (not confirmed: the function doc was not located this pass — re-read it).
<!-- SECTION:DESCRIPTION:END -->
