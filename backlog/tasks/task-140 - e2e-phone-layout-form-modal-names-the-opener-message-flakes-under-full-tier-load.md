---
id: TASK-140
title: >-
  e2e phone-layout 'form modal names the opener message' flakes under full-tier
  load
status: Done
assignee: []
created_date: '2026-11-24T20:01:00Z'
updated_date: '2026-12-25T11:24:50Z'
labels:
  - e2e
  - flake
dependencies: []
priority: low
ordinal: 71920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
phone-layout.spec.ts:94 timed out in openModalViaButton (e2e/fixtures.ts, its 5 s predicate) in a full mock-tier run on 2026-11-24 (job mc-t135-gate, PR #210's branch, unrelated code); it passed 3/3 run alone. A load-timing flake, a sibling of TASK-59 and TASK-112 (read their fixes first). Re-grep the line numbers at unit time.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Resolved in PR #488 (142bfd65): raised openModalViaButton nonce poll and .dialogModal visibility timeouts in e2e/fixtures.ts and post-submit toBeHidden timeouts in modal specs to 15_000 ms, and guarded on posts.length > prior. Follow-up review low recorded in TASK-350.
<!-- SECTION:NOTES:END -->
