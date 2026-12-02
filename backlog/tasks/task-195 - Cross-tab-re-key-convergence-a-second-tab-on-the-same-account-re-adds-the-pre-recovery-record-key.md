---
id: TASK-195
title: >-
  Cross-tab re-key convergence: a second tab on the same account re-adds the
  pre-recovery record key
status: To Do
assignee: []
created_date: '2026-12-02T19:06:00Z'
labels:
  - bug
  - data
dependencies: []
priority: medium
ordinal: 126920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
TASK-192 review r1 (fable re-review 12-02, finding 9): adoptMovedInstanceUrls re-keys the stored record in this tab, but another tab running the same account still holds the old uid; its next tryUpdateLocal re-adds the old-key record (self-consistent old-wellknown copy), giving a duplicate switcher entry until that tab recovers too. No storage listener moves it. Needs a cross-tab convergence design (a storage-event follower or a boot-time rekey sweep like rekeyStoredUsers) rather than a point fix. Promote when: any user-visible duplicate-account report, or when the boot rekey sweep lands for another reason (TASK-192's dev-button pass is the pattern to reuse).
<!-- SECTION:DESCRIPTION:END -->
