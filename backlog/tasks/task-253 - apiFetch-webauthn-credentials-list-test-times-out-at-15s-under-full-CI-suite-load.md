---
id: TASK-253
title: >-
  apiFetch webauthn credentials-list test times out at 15s under full CI-suite
  load
status: Done
assignee: []
created_date: '2026-12-17T22:25:00Z'
updated_date: '2026-12-20T00:47:00Z'
labels:
  - ci
  - flaky
  - test-stability
dependencies: []
priority: medium
ordinal: 184920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Flaky on CI, green on the cloud VM: 'apiFetch.test.ts > apiFetch wrapper > webauthn credentials list GET renders the keys it fetched' hits TestTimeoutError (15000 ms) leaving the suite at 3318/3319. Three failures on 2026-12-17, two different SHAs: main run 50160820008 (eeef995a, 21:25Z — before PR #327 existed and without its probe step) and PR #327's gate job 50170227800 twice; a --failed rerun of that job was issued to confirm stochasticity. The identical suite passed twice on the 4-core cloud VM the same evening (runs on ad78d003 and fbb60e536e). Same class as TASK-99 and TASK-112 (tests that drive UI flows via vi.waitFor flake only under full-suite load on the CI runner). The test is a UI flow: showusersettings -> webauthn manage -> waitFor rendered key labels; suspicion is runner CPU contention stretching the waitFor past 15 s, not the code under test. Investigate like TASK-112: reproduce under load, then either raise the timeout for UI-flow tests, make the wait tolerant, or split the file's shard.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Rerun result 2026-12-17: 'gh run rerun 50170227800 --failed' completed SUCCESS a few minutes later — same SHA, same job, green. Confirmed stochastic (full-suite load contention), not deterministic.

Closed 2026-12-19 in PR #331 (merged 835ebb90): root cause was inside `showusersettings()` (not `vi.waitFor`), which awaited `navigator.mediaDevices.enumerateDevices()` and `fetch("/getupdates")` before `settings.show()`. Moved both probes off the dialog-open path (reading `getDefaultAudio()` and `rights.allow` synchronously first), stubbed same-origin `/getupdates` in `src/webpage/test/setup.ts` to isolate page tests from `service.test.ts`'s `/__test/sw-updates` middleware, stubbed `/oauth2/tokens` + added regression test in `src/webpage/apiFetch.test.ts`, and replaced two fixed 50 ms sleeps in `src/webpage/settingsGetRefusals.test.ts` with `vi.waitFor`. Verified green on cloud-test (`task-253-854c188d35-20261220T002620Z`) and CI (`gate`, `claude-review` PASS, `CodeQL`, `automerge`). Three review lows recorded in `docs/local/next-pr-lows.md` (`L115`–`L117`).
<!-- SECTION:NOTES:END -->
