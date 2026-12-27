---
id: TASK-377
title: >-
  Support second-factor (MFA) retry on password, email, and application-edit
  forms
status: To Do
assignee: []
created_date: '2026-12-27T06:24:45Z'
labels:
  - settings
  - security
dependencies: []
priority: high
ordinal: 301960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Add mfaRetry handling to the change-password, change-email, and application-edit forms (src/webpage/localuser.ts) so they prompt for a second factor and retry with X-Discord-MFA-Authorization when the server responds 400 / 60003, and drop the unused inline code input on password/email (and username if small, else split to its own card). Due 2027-01-04. Tests for each form: 400 60003 prompt + retry with header, security-key-only account, account without second factor (unchanged), and cancelling the prompt (nothing saved, form stays usable).
<!-- SECTION:DESCRIPTION:END -->
