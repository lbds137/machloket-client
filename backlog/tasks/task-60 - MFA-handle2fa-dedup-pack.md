---
id: TASK-60
title: MFA handle2fa dedup pack
status: Done
assignee: []
created_date: '2026-11-19T22:20:00Z'
updated_date: '2026-12-07T00:38:00Z'
labels:
  - deferred
dependencies: []
priority: medium
ordinal: 830
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
(a) handle2fa's own challenge parse (settings.ts ~2277) is still unguarded while the handleMfa copy got the try/catch — same dead-form failure mode on a malformed login challenge.
(b) handle2fa derives its URLs from match[0] (bare /api, unversioned — works only if the server aliases /api to /api/vN, unverified in production); the MFA1 flow uses the versioned base — fold into the dedup pass.
(c) The webauthn assertion ceremony is duplicated (handle2fa's arm + handleMfa's) — dedup candidate.
Trigger: next touch of handle2fa or the login 2FA flow.
<!-- SECTION:DESCRIPTION:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Landed in PR #277 (c03fa3c0): deduplicated WebAuthn assertion ceremony between handle2fa and handleMfa into shared runWebauthnAssertion() with globalThis-safe API checks, early cancel bails, and uniform challenge shape validation (parts a/b were already on main).
<!-- SECTION:FINAL_SUMMARY:END -->
