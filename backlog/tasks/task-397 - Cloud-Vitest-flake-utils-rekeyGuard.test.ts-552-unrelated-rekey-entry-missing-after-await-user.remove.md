---
id: TASK-397
title: >-
  Cloud Vitest flake: utils/rekeyGuard.test.ts:552 unrelated rekey entry missing
  after await user.remove()
status: Deferred
assignee: []
created_date: '2026-12-28T05:17:59Z'
updated_date: '2026-12-28T14:36:59Z'
labels:
  - testing
  - flake
dependencies: []
priority: low
type: bug
ordinal: 321960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Deferred on 12-28 (Lila). Trigger: 2nd sighting in a healthy cloud run.

Observed once in cloud run task394-b0f9891da6-20261228T043909Z (r2 green): utils/rekeyGuard.test.ts:552 ('remove() prunes entries naming the removed uid, from or to; unrelated ones survive') failed with expected undefined to match {at: 3, to: 'w@prune.testhttps://w.prune.test'}. Likely cross-file shared-origin localStorage.clear() during async user.remove() in concurrent Vitest browser workers.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-28 (forensic inspection of refs/cloud-test-read/task394-b0f9891da6-20261228T043909Z): Failed once alongside unhandled error precacheManifest.test.ts ('Cannot connect to the server in 60 seconds'); failing test took 749ms. Verified @vitest/browser-playwright gives each worker a separate browser.newContext() (no shared localStorage between concurrent workers) and Specialuser.remove() calls forgetStored() synchronously before await forgetCachedFiles(). Zero repros across probes/test.out (383/383, 4931/4931), task394-r2, PR #539, PR #540, and PR #541 (task395-b0f7fb625d-20261228T070152Z). Deferral candidate (trigger: 2nd sighting in a healthy cloud run) for docs/local/card-audit-1228.md; not deferred yet.
<!-- SECTION:NOTES:END -->
