---
id: TASK-245
title: 'Review lows: auth, cookies and the accounts store'
status: Done
assignee: []
created_date: '2026-12-17T21:20:31Z'
updated_date: '2026-12-20T12:55:00Z'
labels:
  - review-lows
dependencies: []
priority: low
ordinal: 176920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Leftovers from reviews of merged PRs, read against main on 2026-12-17 (carried-lows.md triage). Evidence in brackets. A PR touching the area takes any line; tick with the PR number or the decline reason.

- [x] #238 messageSend.test: the :309-328 area has the same real-timer Retry-After:1 shape the budget PR fixed in rateLimit.test.ts — the send-path test asserts rateLimitRemaining > 500 against a 0.01 body window; give it the fractional-header treatment when touched (verified still present). — PR #343 (`2faa1934`)
- [x] #238 rateLimit.test: the two fractional-header tests (src/webpage/rateLimit.test.ts:1075-1109) hold a 200 ms margin — 300 ms wait vs the 500 ms header window; widen it (wait 150, or header 0.8) like the 0.3 family (verified). — PR #343 (`2faa1934`)
- [x] #225 channel: the send path reads headers via res.getResponseHeader per name (channel.ts:4757) and logs Refused to get unsafe header when unexposed — check getAllResponseHeaders first (verified). — PR #343 (`2faa1934`)
- [x] #225 tests: no XHR-path X-RateLimit-Global test (only unit-level rateLimitWindows.test.ts:116/:166 cover the header — verified); also note rateLimit.test.ts still waits on real timers throughout (suite-time note). — PR #343 (`2faa1934`, XHR-path global test added; real-timer suite-time note acknowledged, already short fractional waits)
- [x] TASK-192 r5 dev settings: the clear-well-knowns button glue (freshByKey lookup -> rekeyStoredUsers -> saveAccounts -> live adoption -> reload) is untested — only its helpers are (movedWellknownRecovery.test.ts:557/:1262 — verified); a button-path test needs reload interception. r6 adds: the clear also leaves Localuser.info/serverurls stale until the reload — update them while there. — PR #343 (`2faa1934`)
- [x] PR #262 r3 utils: the key derivation (value ?? wellknown ?? api + typeof key check) is open-coded twice in refreshWellKnownsAndRekey — extract storedRecordKey(record) so the two guards cannot drift (not confirmed: the function moved/renamed — re-locate the two sites first). — already landed in `76cb073f` (`storedRecordKey` in `localuser.ts`), verified in PR #343
- [x] PR #262 r3 utils: reword the try-branch collision comment — the incumbent at users[rekeyed] may also be junk an earlier catch iteration kept at its own key, not only a constructable record (not confirmed this pass). — already landed in `76cb073f` (`utils.ts`), verified in PR #343
- [x] PR #262 r3 optional e2e: no pin drives refreshWellKnownsAndRekey end to end into a collision drop asserting pendingLogouts reached the PERSISTED userinfos (unit pins check in-memory info only). — PR #343 (`2faa1934`, end-to-end persisted-store pin in `movedWellknownRecovery.test.ts`)
- [x] PR #275(2) utils: extract a shared postCookieLogout(api) helper for sendPendingLogout and sendDirectOrphanLogout (grep finds no such helper — verified). — PR #343 (`2faa1934`)
- [x] PR #275(3) utils: note in the unreadable-store 204-orphan branch comment that the in-memory cookieModeHosts mark does not outlive the page (verified absent). — PR #343 (`2faa1934`)
- [x] PR #275(4) cookieLogin.test: add a direct assertion that syncApiHostCaches keys cookieModeHosts by hostname (shared.test, not shared.test:3001) (verified absent). — PR #343 (`2faa1934`)
- [x] PR #277(1) formSubmit.test: the two closeWhenCancelled detaches tests (:691, :718) now spy both add and removeEventListener but still assert abortAdds toHaveLength(1) (:710) — loosen to every added listener having a matching remove (partially landed). — PR #343 (`2faa1934`)
- [x] PR #277(4) optional: pass cancelled through to fetchRetryOnce on handleMFA step 1 so a superseded submit cancels the in-flight request too (not confirmed). — PR #343 (`2faa1934`)
- [x] PR #316(1) utils: handle or document the ignored writeAccounts false (dropped) return in updateLocal, adoptMovedInstanceUrls and healInterleavedMove (bare calls at utils.ts:1537, :1836, :1998 — verified). — PR #343 (`2faa1934`)
- [x] PR #316(2) utils: clear rolledBackArrayLength in a microtask or narrow it so a direct arr[n] = big rollback cannot swallow a later unrelated arr.length = n + 1 write; note multi-arg push(big, small) / pre-existing unshift(big) rollback limits (utils.ts:1234-1241 — verified narrow compare). — PR #343 (`2faa1934`)
- [x] PR #316(4) utils: give a superseded refused-window switch in persistAccountSwitch its own refusal kind (or resolve to the newer record) instead of refused: ended-elsewhere (the return type still says {refused: ended-elsewhere} — verified). — PR #343 (`2faa1934`, returns `{refused: "session-superseded"}`)
- [x] PR #316(5) utils: check whether TASK-226 D4 step 3 deleting fresh.users[windowKey] needs a rekeys[windowKey] ledger entry for another tab still holding storeKeyUid === windowKey (TASK-226 itself is Done — this asks about the landed code). — PR #343 (`2faa1934`, atomically inserts `rekeys[windowKey]` when deleting `fresh.users[windowKey]`)
- [x] PR #316(6) settingOverlay: optionally extract rebaseAccountsOverlay + login_gen helpers from utils/storage/settingOverlay.ts into an accountsRebase.ts and deduplicate the cap-eviction/key-map merge loops (grep finds no rebaseAccountsOverlay — verified). — PR #343 (`2faa1934`, extracted to `src/webpage/utils/storage/accountsRebase.ts`)
- [x] PR #316(7) utils: decide whether Specialuser.remove() should check login_gen (stale tab logout vs newer login), and note any remote save of from drops a refused move from overlay until the next write lands (not confirmed: re-read remove() when touched). — PR #343 (`2faa1934`, decided explicit user remove intentionally does not gate on `login_gen` and documented both invariants)
- [x] PR #263/D8 r3 L4 apiFetch: claimEndedAccountRoute returning undefined on owner mismatch (apiFetch.ts:100-106 — verified unchanged) leaves a dead page with no /login route if a stale owner ever held the active registration (server session already revoked; no exposure). — PR #343 (`2faa1934`, load-bearing invariant documented in `apiFetch.ts`)
<!-- SECTION:DESCRIPTION:END -->
