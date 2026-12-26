---
id: TASK-137
title: >-
  Joint CI gate: real-server e2e tier in CI, mock responses validated against
  server schemas
status: Done
assignee: []
created_date: '2026-11-24T18:24:00Z'
updated_date: '2026-12-26T20:55:54Z'
labels:
  - ci
  - contract
  - server-joint
dependencies: []
priority: medium
ordinal: 68920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: Deck's client+server coupling survey for Lila, 2026-11-24. Today e2e-real/ runs only locally against the server harness, and the mock tier is typed against the client's own jsontypes, so client/server drift passes CI. Cheaper first step: validate the mock instance's responses against the server's schemas.json with ajv in the mock tier. Full step: run e2e-real/ in CI against the server harness (the server repo is private; needs a CI-safe way to boot it). Joint with Machloket Server.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-22, step 1: the checker is built and parked on the local branch mock-contract (e2e/contract.ts and its spec, wired into the mock's JSON answers and gateway events; opt-in, needs the server's generated schemas). It cannot land yet: a real throwaway instance's own answers fail those schemas, so the check would be red against a correct mock. Reported to Machloket Server. Trigger to resume: the server's real answers pass its schemas without type coercion. Then fix only mock drift, meaning a rule the real answer passes and the mock fails; also cover the mock answers that call route.fulfill directly.

2026-12-22, step 1 is PR #396: the check loads the server checkout's own contract harness through MACHLOKET_SERVER_CONTRACT and excuses the faults on that checkout's known list. Six mock faults in READY and GUILD_CREATE fixed; the missing region is TASK-283. Left: (a) run the whole mock tier once with the variable set, so far only the boot spec has been; it needs a local run, since the schemas are private; (b) ask Machloket Server to add GUILD_CREATE to its own contract walk, which has no real sample of it; (c) the full step, the real-server tier in CI.

2026-12-23: back to To Do, since nobody is on it. Left are (a), (b) and (c) above; (a) needs nothing from anyone.

2026-12-26 cleanup: Step 1 shipped in PR #396. Leftovers (a) and (b) folded into TASK-323; item (c) (run e2e-real tier in CI) moved to Deferred card TASK-362.
<!-- SECTION:NOTES:END -->
