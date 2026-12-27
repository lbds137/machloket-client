---
id: TASK-371
title: e2e/narrow-desktop.spec.ts:171 Tab-walk timeout flake on webkit-phone
status: Done
assignee: []
created_date: '2026-12-27T01:53:44Z'
updated_date: '2026-12-27T06:28:35Z'
labels:
  - e2e
  - webkit
  - flake
dependencies: []
priority: low
ordinal: 295960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Observed 30s timeout on [webkit-phone] in PR #500 CI run 52038682378 (e2e-webkit shard 1); passed on rerun and 3 other runs. The test runs 4 x 40 sequential Tab presses with 4 inside() IPC checks each (640 round-trips). Batching the 4 inside() checks per Tab press into a single page.evaluate would cut IPC overhead 4x and eliminate WebKit runner timeouts.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-27: Merged PR #506 (44013bb3). Batched stops() containment checks in e2e/narrow-desktop.spec.ts into a single page.evaluate per Tab press. Cloud run task371-a0c1c21877-20261227T060640Z green; claude-review r1 PASS (0M/2L, logged on TASK-376).
<!-- SECTION:NOTES:END -->
