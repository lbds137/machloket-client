---
id: TASK-251
title: 'CI: decide whether main seeds the Playwright browser cache'
status: Done
assignee: []
created_date: '2026-12-17T21:20:57Z'
updated_date: '2026-12-20T06:27:00Z'
labels:
  - review-lows
dependencies: []
priority: low
ordinal: 182920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Decision line from the PR #241 review (carried since 11-29; re-read against main on 2026-12-17).

main rarely seeds the Playwright browser cache: .github/workflows/ci.yml on main runs only for backlog pushes and is not in .github/post-merge-workflows (which lists only codeql.yml — verified), so the cache gains only on PR re-pushes and costs 4 s to save.

Decide on the next CI PR: add ci.yml to post-merge-workflows (a full gate per merge, which also gates main post-merge) or drop the cache. The codeql.yml comment half of the same review low already landed (verified 2026-12-17).
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Resolved 12-20 in PR #335 (9c1c9687): added workflow_dispatch and push-only paths-ignore [backlog/**] to .github/workflows/ci.yml and listed ci.yml in .github/post-merge-workflows so automerged PRs gate main post-merge and seed the Playwright browser cache for future PRs and Dependabot bumps. Confirmed live post-merge workflow_dispatch run on main (gh run view 50591159256).
<!-- SECTION:NOTES:END -->
