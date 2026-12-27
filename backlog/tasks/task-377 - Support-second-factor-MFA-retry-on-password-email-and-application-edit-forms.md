---
id: TASK-377
title: >-
  Support second-factor (MFA) retry on password, email, and application-edit
  forms
status: Done
assignee: []
created_date: '2026-12-27T06:24:45Z'
updated_date: '2026-12-27T07:45:11Z'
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

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Shipped in PR #509 (merge 8a2a0a66) and verified deployed on production (/getupdates = 8a2a0a660dd1d6f090566100f37098c6aaaffc3a). 1 claude-review round (PASS, 0M/4L); cloud runs: r1 test-spy bug (6 failures), r2 hit TASK-301 e2e flake (all 4631 unit tests green), r3 green (task377-fix-r3-b2cd58a1ca-20261227T072334Z). Lows logged on TASK-370.
<!-- SECTION:NOTES:END -->
