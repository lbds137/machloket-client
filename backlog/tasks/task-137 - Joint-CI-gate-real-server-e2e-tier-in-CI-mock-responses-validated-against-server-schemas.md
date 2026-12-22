---
id: TASK-137
title: >-
  Joint CI gate: real-server e2e tier in CI, mock responses validated against
  server schemas
status: To Do
assignee: []
created_date: '2026-11-24T18:24:00Z'
updated_date: '2026-12-22T08:02:08Z'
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
<!-- SECTION:NOTES:END -->
