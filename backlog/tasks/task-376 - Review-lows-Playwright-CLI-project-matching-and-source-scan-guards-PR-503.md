---
id: TASK-376
title: 'Review lows: Playwright CLI project matching and source-scan guards (PR #503)'
status: To Do
assignee: []
created_date: '2026-12-27T04:53:16Z'
labels:
  - review-lows
  - e2e
  - testing
dependencies: []
priority: low
type: chore
ordinal: 300960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
From PR #503 (TASK-369) claude-review round 2 (PASS, 0M/3L; item 2 confirmed green by CI e2e (webkit, 1|2)):

- Simplify requestedWebKitProject in playwright.config.ts: drop redundant p === 'webkit-phone' check (covered by startsWith), support variadic --project values and case-insensitive/glob matching (e.g. WebKit-phone / *webkit*), and drop -p (not a Playwright short flag).
- Mention nested template literals inside ${...} in src/webpage/testOnlyExportsGuard.test.ts header comment as a known scanning limitation.
- (Placement note) Consider extracting a shared source-scan glob helper in src/webpage/test/ for navigationGuard, rawFetch, hardcodedText, ownLinks, and testOnlyExportsGuard.
<!-- SECTION:DESCRIPTION:END -->
