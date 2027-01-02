---
id: TASK-405
title: >-
  Fix landing SS3 capture in e2e/ux-shots.spec.ts (unmocked webhooks + ambiguous
  Moderator locator)
status: Done
assignee: []
created_date: '2026-12-30T02:23:21Z'
updated_date: '2027-01-02T09:10:58Z'
labels: []
dependencies: []
priority: low
ordinal: 329960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Pre-existing failure surfaced while running E2E_SHOTS=1 npx playwright test e2e/ux-shots.spec.ts -g "landing hero slides" for PR #554 (flagged in claude-review Low #2). In e2e/ux-shots.spec.ts:460-490, opening Server Roles settings after 97768d2c added online member presences hits two failures: (1) unmocked GET /api/v9/guilds/1200000000000000100/webhooks, and (2) getByText("Moderator", {exact: true}).first() resolves to the #sideDiv role heading behind the settings overlay instead of the Moderator role button inside the settings panel. Add the webhooks GET route stub and scope the Moderator click to the settings roles list.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Fixed in PR #561 (5292b6a6); folded PR #554 r1 Low 1 (LANDING_NOW).
<!-- SECTION:NOTES:END -->
