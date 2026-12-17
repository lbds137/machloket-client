---
id: TASK-189
title: 'Cloud setup follow-ups from PR #237 review rounds 2-3 (lows)'
status: Done
assignee: []
created_date: '2026-11-27T08:28:00Z'
updated_date: '2026-12-17T22:54:00Z'
labels:
  - tooling
  - cloud
  - deferred
dependencies: []
priority: medium
type: task
ordinal: 120920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Seven lows from PR #237 (merged bc93da00) review rounds 2-3, all PASS-verdict, batched for one follow-up PR. First two have teeth:

1. .git/config credential hygiene: the VM copy keeps the session clone config (credential helper, possible http.extraheader token) and the test user then owns it while npm ci runs third-party install scripts. Reviewer: hygiene rather than a leak path, but fix first in the batch: git -C "$trepo" remote remove origin and unset credential.* / http.*.extraheader before the chown (setup.sh ref-hygiene block).
2. Owner-independent git: cp -a keeps the source uid, so if a provisioner ever runs a non-root session, git would refuse the copy (dubious ownership). The round-2 rc checks fail loudly today; make it work instead: cp -r --preserve=mode,timestamps,links (root owns the copy until the later chown) or -c safe.directory on those calls.
3. Dirty-tree check beside the test tree print: HEAD equality does not cover uncommitted edits (cp -a copies those too); add git -C "$trepo" status --porcelain reported or fatal next to test tree.
4. step0.md: add the test tree FAILED instruction (that path exits 0 with no suite line; today the agent would fall through to the root fallback and drop browser tiers).
5. setup.sh probe list: chromium/flock/script MISSING lines never apply (playwright installs its own chromium) - trim or mark informational so step0 reports are not noise every run.
6. suite.md step 3: [ -d /tmp/probes ] && cp returns 1 with no probes and an && -chained agent would skip host.txt; use if.
7. A shell probe for setup.sh branching (hostname guard, root vs non-root, branch cleanup + HEAD check with a fake repo) - the class that bit in rounds 1-2 (origin/main detach, chown-before-git order) is exactly what a probe pins.

Carried line: docs/local/carried-lows.md #237. Related deck-platform note: DP landed setup may share the chown-before-git ordering (flagged in the PR body for their side).

Lows-triage note (2026-12-17): the #237 carried entry is item 7 above and is confirmed in flight — setup.probe.sh exists uncommitted on fix/task-189-cloud-setup-followups, wired into ci.yml. #241 (cloud-setup PR review) also rides this PR: (a) the setup.sh comments around :80-82 and :128-131 may still describe the browser as installed by/as the test user — the Chrome-for-Testing route fetches as root into $bdir then chowns; reword to match (check the branch's current setup.sh first, it reworks ~104 lines); (b) optionally add a "remove $bdir and rerun" hint to the browser VERSION PROBLEM/FAILED line. The playwright/@playwright/test range-alignment half of #241 is already done (both ^1.65.2 in package.json — verified on main).
<!-- SECTION:DESCRIPTION:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Shipped in PR #327 (merged 2026-12-17, three main commits 77237573/067d712f/0cd87f15; content = PR head 1a79ac99, verified by empty diff). All seven items + both #241 halves: credential/ref hygiene block (remotes + auth/exec-bearing config incl. diff/merge drivers, gpg programs, aliases), owner-independent git (cp without ownership + safe.directory everywhere), dirty-tree refusal, step0 test-tree-FAILED handling, probe-list trim, suite.md if-form, offline probe (11 cases, CI gate step), nested playwright-core resolution, recovery hint, stray-process kill, bdir symlink guard. Review rounds 1-3 PASS (round-3 lows carried as L101-L109 in docs/local/next-pr-lows.md; item 2 of round 2 filed as TASK-254). Cloud runs green x4 (interim, ad78d003, fbb60e536e, 1a79ac999c) with suite 309/309 files 3319/3319 tests; red-first proven in two rounds.
<!-- SECTION:FINAL_SUMMARY:END -->
