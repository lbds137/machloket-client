---
id: TASK-159
title: 'Login/register: show progress while a pending logout retry holds the submit'
status: Done
assignee: []
created_date: '2026-11-25T20:24:00Z'
updated_date: '2026-12-25T13:27:00Z'
labels:
  - ux
  - auth
dependencies: []
priority: low
ordinal: 90920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
TASK-149 review: Form.submit awaits submitHeaders, which waits on this page's pending-logout run and another tab's cookie-slot lock (up to the API timeout). The form shows no state meanwhile, and a non-FormError there is only console.error'd. Show a busy state and a visible error.
<!-- SECTION:DESCRIPTION:END -->

## Comments

<!-- COMMENTS:BEGIN -->
created: 2026-11-25T21:10:00Z

---

PR #216 review: when submitHeaders throws a non-FormError (a lock or store error), fall back to undefined headers (a header login) or show a generic form error instead of a console-only failure.

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Landed in PR #493 (2c2e7f5e). Added Form.prototype.syncBusy() keeping the submit button's aria-busy="true" aligned with subbmitting || inFlight.has(fetchURL), converted Form.fetchURL to a getter/setter, added ownsSubmitting ownership tracking across overlapping submits, surfaced non-FormError throws from submitHeaders/preprocessor via showPrimError (suppressed if closed/aborted), added button[aria-busy="true"] CSS with hover/focus-visible parity, and added formSubmit.test.ts coverage.
<!-- SECTION:FINAL_SUMMARY:END -->
