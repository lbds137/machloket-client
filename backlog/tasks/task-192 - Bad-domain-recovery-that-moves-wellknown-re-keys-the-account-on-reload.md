---
id: TASK-192
title: Bad-domain recovery that moves wellknown re-keys the account on reload
status: Done
assignee: []
created_date: '2026-11-29T07:58:00Z'
updated_date: '2026-12-02T23:08:00Z'
labels:
  - bug
  - data
dependencies: []
priority: medium
ordinal: 123920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Localuser's errorBackoff recovery (localuser.ts ~1018-1046, cases 4 and 5 rediscover from the origin or the parent domain) stores moved URLs as userinfo.json.serverurls. In-session the account uid stays fixed (Specialuser freezes the constructed wellknown). After a reload, new Specialuser(json) computes uid = email + the NEW wellknown while the stored record's key is still the old uid, so the next tryUpdateLocal writes a second record under the new key (duplicate account). Also: the recovery's newurls skip the constructor's normalization (api /v9 suffix, trailing slashes) until a reload. Fix shape to decide: re-key the stored record at recovery, or keep wellknown unchanged and move only api/cdn/gateway. Red-first: a recovery that changes wellknown, then a reload, leaves one stored record. Found in review of the apiFetch origin-guard PR (11-29); pre-existing.
<!-- SECTION:DESCRIPTION:END -->
