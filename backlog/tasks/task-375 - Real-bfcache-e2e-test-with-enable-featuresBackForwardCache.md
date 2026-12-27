---
id: TASK-375
title: Real bfcache e2e test with --enable-features=BackForwardCache
status: To Do
assignee: []
created_date: '2026-12-27T04:53:15Z'
labels:
  - e2e
  - testing
dependencies: []
priority: low
ordinal: 299960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Split from TASK-369 (PR #499, TASK-130 round-3 review low): current bfcache e2e tests in e2e/full-storage-login.spec.ts dispatch synthetic PageTransitionEvent. Add an e2e test launching Chromium with --enable-features=BackForwardCache to exercise real browser bfcache restore on session-only accounts.
<!-- SECTION:DESCRIPTION:END -->
