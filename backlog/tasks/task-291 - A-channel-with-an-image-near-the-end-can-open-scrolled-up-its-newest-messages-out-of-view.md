---
id: TASK-291
title: >-
  A channel with an image near the end can open scrolled up, its newest messages
  out of view
status: Done
assignee: []
created_date: '2026-12-23T05:18:02Z'
updated_date: '2026-12-23T06:38:02Z'
labels: []
dependencies: []
priority: medium
type: bug
ordinal: 215960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Seen in CI on 2026-12-23 (run 51252366502, first attempt, e2e shard 2, message-edit-empty.spec.ts:54): the channel opened at the bottom, then about 0.3 s later its scrollTop went from 487 to 238 and stayed there. The two newest messages were left below the view, with nothing scrolled by the user.

Observed in the trace: the message moved 249 px down under a still pointer, so its hover buttons went away and the test waited 30 s for them. The rerun passed.

Not confirmed, where to start: the size observers in src/webpage/infiniteScroller.ts (createObserver) correct scrollTop when a row changes height unless atBottom() holds, and the channel has a video poster and an embed thumbnail above the last messages. Click-driven scrolling by Playwright has not been ruled out either.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The cause is shown by a test that fails before the fix
- [x] #2 A channel opened at its newest message stays there while images above it load
- [x] #3 A reader scrolled up keeps their place while images load
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
The CI failure was not the app. Playwright retried a click on a hover button that was still moving (the member list was opening, 16 px in the 250 ms after the channel opened); the retry scrolled the button to the bottom edge, 487 to 238, and the message left the pointer. A probe reproduced the exact values.

Two real faults were found on the way, in the size observers of src/webpage/infiniteScroller.ts: growth of any row on screen was added to scrollTop, so a reader above it was pushed down (0 to 366 in e2e/channel-images-load.spec.ts), and growth before the first measurement left a channel opened at its newest message short of it.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
PR 410 (e4703e19). The scroller follows the list down while the view rests at the newest message, and leaves any other view to the browser scroll anchoring, with a fallback where there is none. openMockChannel waits for the member list to finish opening, which was the CI failure.
<!-- SECTION:FINAL_SUMMARY:END -->
