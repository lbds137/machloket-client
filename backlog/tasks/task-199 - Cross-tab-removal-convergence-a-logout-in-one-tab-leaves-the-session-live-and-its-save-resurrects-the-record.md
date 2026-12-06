---
id: TASK-199
title: >-
  Cross-tab removal convergence: a logout in one tab leaves the session live and
  its save resurrects the record
status: Done
assignee: []
created_date: '2026-12-02T23:08:00Z'
updated_date: '2026-12-06T18:50:00Z'
labels:
  - bug
  - data
dependencies: []
priority: low
ordinal: 130920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found during the account re-key convergence design (docs/design/account-rekey-convergence.md § Found work, D7): a logout in one tab does not invalidate the same session's record kept live by another tab — the other tab's next save resurrects the record, and a switch to the removed entry warns and re-adds it (D4's third case). The re-key ledger's anchor machinery (id match) could serve removal convergence too. The header-token case and the cookie case differ (a cookie logout clears the one browser cookie; header logouts end only that session). Scope: extend the convergence layers (guard/follower/sweep) to removal-shaped changes. Pre-design note: accountSave.test.ts pins "leaves the account absent when another tab removed it and the full save is refused" — the landed-save path is the uncovered one.

Slice-1 review addition (fable round 1, finding 5, spec-conformant — D7 puts removal convergence out of scope): a stale tab's remove() now prunes the old→new ledger entry while the record at `to` survives, so other stale tabs at `old` re-add the duplicate with no entry left to converge on. When this task's removal-semantics ruling lands, decide whether removal prunes should become lazy (prune at fold-time rather than remove-time) so the entry survives long enough to converge the surviving record's other stale tabs.

RULING (Lila, 2026-12-04, relayed verified via Deck — AskUserQuestion in session 96a99c2b): "End it everywhere" — a logout ends the session on the server, so other tabs get logged out on their next request (Discord's behavior); a stale tab cannot bring the account back. Companion ruling, same hour: the D3 heal's chain stay-armed rule ships as-is for now (narrowing it closes none of the resurrection problem while costing convergence — the TASK-204 duplicate shape), and THIS fix narrows it fail-closed as part of landing removal convergence. D7's residual bullet cites both rulings. The header-token vs cookie-case split still needs its design pass inside this task.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
D8 slice 1 MERGED: PR #267 (9ebbb802 2026-12-06) — tombstone ledger, remove() through the re-key ledger both ways (chains included), save-path refusals, clear-on-landing. Gemini r1 CHANGES -> r2 ACCEPT; claude-review PASS. Remaining: slice 2 (live storage handler, D4 switch refusal, ended-elsewhere outcome), slice 3 (chain narrowing, e2e-real logout pin).

D8 slice 2 MERGED: PR #268 (c37d34db 2026-12-06) — ended-elsewhere outcome (store-key grouping, owner-pinned route ticket, bounded 3s header logout), triggers (storage handler, refused save/adoption, /channels boot after cookie migration), D4 switch refusal + picked Specialuser write, test sessionStorage isolation. Gemini r1+r2, Claude r3+r4 PASS-with-lows, PR claude-review PASS. Remaining: slice 3 (chain narrowing, #263/#268 carried lows, e2e-real logout pin).

2026-12-06: D8 slice 3 merged in PR #269 (8b7d42d3) — fail-closed chain narrowing (6.1-6.6), PR #263/#268/slice-1 lows folded, and e2e-real/cross-tab-logout.spec.ts verified against throwaway server (2/2). All D8 slices (#265 design, #267 slice 1, #268 slice 2, #269 slice 3) merged on main; TASK-199 complete. 5 low review findings recorded in docs/local/carried-lows.md (docs drift bullet rides TASK-203 docs audit).
<!-- SECTION:NOTES:END -->
