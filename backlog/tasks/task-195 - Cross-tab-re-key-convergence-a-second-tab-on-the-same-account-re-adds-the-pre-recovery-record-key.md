---
id: TASK-195
title: >-
  Cross-tab re-key convergence: a second tab on the same account re-adds the
  pre-recovery record key
status: To Do
assignee: []
created_date: '2026-12-02T19:06:00Z'
updated_date: '2026-12-02T23:09:00Z'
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

In-tab form (TASK-192 round-6 claude-review, finding 1, PASS on b8448891): other live `Specialuser` copies of the moved account inside THIS tab (any later `getBulkUsers()` call, `utils.ts:2115`, or the switcher's copies) also keep the old uid — one of their `updateLocal`s re-adds the old key, and `invalidateAccount`/`adoptCookieSession` (matching by `u.uid`) miss them. Unreachable today because `Localuser.users` holds the same object as `thisUser.userinfo`; the same convergence design should walk `liveSpecialUsers` (move matching same-uid+token instances) or the boot sweep should cover it.

DESIGN RECORDED (12-02, council-reviewed, 4 families): `docs/design/account-rekey-convergence.md` (Accepted). Shape: id-anchored `rekeys` ledger inside `userinfos` written atomically with the re-key (D1); write-path guard in `updateLocal` with absent-key and present-key branches (D2); storage-event follower in production only, landing the authority's record and no write when converged (D3); resolve-then-pointer-only switch write (D4); fold sweep inside `getBulkUsers` with identity-field rewrite, hook firing and no-op skip (D5); carried lows r1/r5/r6 close with the family (D6). Grounding found a bigger vector than the review round did: the switcher's wholesale snapshot write reverts other tabs' landed facts (design defect 2). Implementation slices 1-6 in the doc's phasing table; found work filed separately (cross-tab removal convergence, TASK-199).
<!-- SECTION:DESCRIPTION:END -->
