---
id: TASK-48
title: safeLink internal rewrite origin check (verify)
status: Done
assignee: []
created_date: '2026-11-19T22:20:00Z'
updated_date: '2026-12-14T08:34:00Z'
labels:
  - probe-first
  - deferred
dependencies: []
priority: medium
ordinal: 690
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Verify the shipped safeLink rewrite hardening (4dbed87c, on main) fully covers the internal channel-link rewrite surface — the fix requires the client's or the instance's origin for internal links. Re-verify at the next safeLink/linkSafety touch.
<!-- SECTION:DESCRIPTION:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Verified across all 10 MarkDown.safeLink call sites and hardened in PR #314 (merge d43eb18d): externalUrl(url) now runs before own-origin matching and ALLOWED_PROTOCOLS is required on both Url.protocol and wellknown, closing an opaque-origin ('null' === 'null') bypass where javascript:/mailto: against a malformed wellknown matched as an internal /channels/ link. Covered by red-first unit tests in linkSafety.test.ts.
<!-- SECTION:FINAL_SUMMARY:END -->
