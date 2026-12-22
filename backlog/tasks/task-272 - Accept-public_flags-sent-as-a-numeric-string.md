---
id: TASK-272
title: Accept public_flags sent as a numeric string
status: To Do
assignee: []
created_date: '2026-12-22T08:02:25Z'
labels: []
dependencies: []
priority: medium
ordinal: 196960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The server sends a user's public_flags as a string on some routes (message history authors, invite inviters) and as a number on others. User.updateUser in src/webpage/user.ts keeps only finite numbers, so a string is dropped and the flag badges could be missing for someone seen only through those routes. From reading the code plus a live sample whose value was "0"; a missing badge has not been reproduced. Red-first: a user whose public_flags arrives as a numeric string shows the same badges as one whose value is a number; malformed strings stay ignored. The server side was reported to Machloket Server on 2026-12-22.
<!-- SECTION:DESCRIPTION:END -->
