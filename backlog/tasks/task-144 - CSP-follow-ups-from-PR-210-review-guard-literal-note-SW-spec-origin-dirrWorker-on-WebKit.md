---
id: TASK-144
title: >-
  CSP follow-ups from PR #210 review: guard literal note, SW spec origin,
  dirrWorker on WebKit
status: Deferred
assignee: []
created_date: '2026-11-24T20:45:00Z'
updated_date: '2026-12-25T09:21:49Z'
labels:
  - csp
  - e2e
dependencies: []
priority: low
ordinal: 75920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
From claude-review on PR #210 (all low): (1) vite.config.js evalCallFiles and importingPolicyChunks fail on eval(/Function(/import inside string or comment literals in emitted JS: add one comment line saying rephrase the literal, never loosen the regex. (2) e2e/csp.spec.ts service-worker spec hard-codes /^http:\/\/localhost:4173\/$/: derive the expected scope from baseURL. (3) The bundled dirrWorker (src/webpage/utils/utils.ts, initWorker) is WebKit-only and runs in no tier: add runtime coverage if a WebKit project lands.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-25: Items (1) and (2) landed in PR #474 (16b8a716). Keeping TASK-144 open with item (3) (bundled dirrWorker WebKit runtime coverage) explicitly deferred until a WebKit Playwright project lands.
<!-- SECTION:NOTES:END -->
