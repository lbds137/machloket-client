---
id: TASK-250
title: 'Review lows: e2e mock and e2e-real tiers'
status: Done
assignee: []
created_date: '2026-12-17T21:20:56Z'
updated_date: '2026-12-26T20:55:49Z'
labels:
  - review-lows
dependencies: []
priority: low
ordinal: 181920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Leftovers from reviews of merged PRs, read against main on 2026-12-17 (carried-lows.md triage). Evidence in brackets. A PR touching the area takes any line; tick with the PR number or the decline reason.

- [x] TASK-22 closeout e2e/mock: drop register_dateOfBirth_minimum: 13 from default MOCK_POLICIES_CONFIG (e2e/mock/index.ts:204 — verified) so the default config route stays stock-spacebar shaped unless a spec opts in via policiesConfig. (PR #333)
- [x] PR #313(1) e2e-real: align the comment above test 1 in e2e-real/api-auth-probes.spec.ts (redirect:error vs rawRest redirect:manual) (comment at :47 still says error — verified). (PR #346)
- [ ] PR #313(2) e2e-real: de-race the conditional send in test 3 (Promise.race the /login URL wait vs the send, or omit the send if the gateway close reliably routes) (no Promise.race in the file — verified open; deferred pending a live `e2e-real` server run to verify runtime behavior).
- [x] PR #313(3) e2e-real: optionally drop the redundant per-test beforePath/finally location-restore blocks in the two new apiFetch.test.ts tests now that beforeEach restores savedLocation (not confirmed). (PR #346 — restored in `afterEach` too)
- [x] PR #313(4) optional e2e: cover ?goback= for the /channels boot-refusal and switcher late-refusal callers. (PR #346)
- [x] PR #259 e2e: the switcher-opening sequence (#userinfo -> .profile -> Switch accounts -> .accountSwitcher -> row -> .serverURL) is duplicated in two-tab-rekey.spec.ts — extract a local expectOneSwitcherRow(page) helper so both runs stay in sync (no such helper exists — verified). (PR #333)
- [x] PR #259 e2e: restate the scratch-neuter evidence in the two-tab-rekey.spec.ts comment itself (it points at the commit message; :23 still says see the commit message — verified) so the file holds its own evidence (the red: page 2 post-convergence draft keys at the new uid). (PR #333)
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Status check 12-21: back to To Do. Only the PR #313(2) line is left (no Promise.race in e2e-real/api-auth-probes.spec.ts on main). It needs a live e2e-real run against a throwaway server to confirm the runtime behaviour; nobody has scheduled that run.

2026-12-26 cleanup: 6 of 7 items shipped in PRs #333 and #346. Moved remaining item PR #313(2) (e2e-real/api-auth-probes.spec.ts test 3 conditional send de-race, verified open on main) to Deferred card TASK-360.
<!-- SECTION:NOTES:END -->
