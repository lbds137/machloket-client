---
id: TASK-205
title: >-
  Rekey ledger entry can describe a move whose record placement a kept
  unconstructable record silently overwrote
status: In Progress
assignee:
  - machloket-client
created_date: '2026-12-03T15:48:00Z'
updated_date: '2026-12-04T08:09:25Z'
labels:
  - bug
  - rekey
dependencies: []
priority: low
ordinal: 136920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found in TASK-195 slice 4 revision (implementer flag, fable-review R7 adjacent): in rekeyStoredUsers, a record Specialuser cannot construct is kept at its old key via the constructor-throw catch WITHOUT the re-key-collision warn (that warn fires only in the two-constructable branch). When a moved record re-keys onto that same key, the kept record silently displaces the moved record's placement (last-in-iteration), while the newly recorded ledger entry (built from the record captured at move time, R7) still describes the move. The D2/D3 gates then see a record at entry.to that is NOT the moved account and decline fail-closed with warns — no corruption, but the warns describe a state the ledger says is a move. Candidate fix: make the catch path loud (the same collision warn) or place kept records only when the key is unclaimed. File as low; decide with the D1 ledger owner's hat on.
<!-- SECTION:DESCRIPTION:END -->
