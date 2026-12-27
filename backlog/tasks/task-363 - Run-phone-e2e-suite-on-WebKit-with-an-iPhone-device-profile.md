---
id: TASK-363
title: Run phone e2e suite on WebKit with an iPhone device profile
status: Done
assignee: []
created_date: '2026-12-26T20:54:18Z'
updated_date: '2026-12-27T01:53:38Z'
due_date: '2027-01-11'
labels:
  - e2e
  - webkit
  - mobile
dependencies: []
priority: medium
type: task
ordinal: 287960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Target: before 2027-01-11.

Run the existing phone e2e suite (e2e/*.spec.ts) on WebKit with an iPhone device profile alongside the present chromium-phone (Pixel 7) profile in playwright.config.ts.

Step 1: measure how many phone tests pass on WebKit + iPhone as-is and categorize failures.

Related: TASK-144 (Deferred: bundled dirrWorker WebKit runtime coverage unblocks once a WebKit Playwright project lands).
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-26: Merged via PR #500 (aa282a3e). Added opt-in webkit-phone (iPhone 15, PW_WEBKIT=1) Playwright project and sharded CI e2e-webkit jobs into gate; fixed 4 real WebKit bugs red-first (Directory.home lazy OPFS with boot persist preserved, voiceChatResize hidden sync, menuKey WebKit synthesis with 50ms/300ms Windows dedup, #channelw keydown typing redirect + saveCaretPosition empty-selection restore) and documented browser-capability skips/adjustments. 375/398 -> 398/398 WebKit pass rate.
<!-- SECTION:NOTES:END -->
