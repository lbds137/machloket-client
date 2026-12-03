---
id: TASK-199
title: >-
  Cross-tab removal convergence: a logout in one tab leaves the session live and
  its save resurrects the record
status: To Do
assignee: []
created_date: '2026-12-02T23:08:00Z'
updated_date: '2026-12-03T02:53:00Z'
labels:
  - bug
  - data
dependencies: []
priority: low
ordinal: 130920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found during the account re-key convergence design (docs/design/account-rekey-convergence.md § Found work, D7): a logout in one tab does not invalidate the same session's record kept live by another tab — the other tab's next save resurrects the record, and a switch to the removed entry warns and re-adds it (D4's third case). The re-key ledger's anchor machinery (id match) could serve removal convergence too, but the user-visible semantics need a ruling first: does a logout end the session in other tabs (Discord's behavior: yes, logout kills the token server-side so the other tab's next request 401s), or keep it? The header-token case and the cookie case differ (a cookie logout clears the one browser cookie; header logouts end only that session). Scope: decide the ruling, then extend the convergence layers (guard/follower/sweep) to removal-shaped changes, or record the warn-only policy as final. Pre-design note: accountSave.test.ts pins "leaves the account absent when another tab removed it and the full save is refused" — the landed-save path is the uncovered one.

Slice-1 review addition (fable round 1, finding 5, spec-conformant — D7 puts removal convergence out of scope): a stale tab's remove() now prunes the old→new ledger entry while the record at `to` survives, so other stale tabs at `old` re-add the duplicate with no entry left to converge on. When this task's removal-semantics ruling lands, decide whether removal prunes should become lazy (prune at fold-time rather than remove-time) so the entry survives long enough to converge the surviving record's other stale tabs.
<!-- SECTION:DESCRIPTION:END -->
