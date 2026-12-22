---
id: TASK-182
title: >-
  401 path: trust the server's 40001 dead-credential code, probe only as
  fallback
status: Done
assignee: []
created_date: '2026-11-26T16:36:00Z'
updated_date: '2026-12-22T06:38:45Z'
labels:
  - auth
  - server-contract
dependencies: []
priority: medium
ordinal: 113920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Server TASK-310 (machloket-server #304, 1e70f444f; relayed by the Machloket Server session 2026-11-26, not yet deployed to A/B) gives a 401 a tested contract: 401 + body code 40001 = the credential THAT request carried was refused (Authorization header when present, even empty, else the auth cookie). Other 401 codes (401, 50014, 50027) are endpoint refusals with the session live (rare: 50014 from /auth/sessions after a racing account deletion; the next request answers 40001). Wrong-password forms answer 400. Contract: server docs/design/token-storage.md "Dead-credential answer".

Client today (src/webpage/utils/apiFetch.ts probeUnauthorized): every post-auth 401 sends a GET <api>/users/@me probe with the credential read at CALL time (PR #229 / TASK-169). With the contract the second request is unnecessary on instances that speak it.

Shape to decide at unit time: (1) read the 401 body code (bounded, a clone so callers keep the body); 40001 -> dead verdict for the credential the request SENT (capture it at send time, not at 401 time: a token READY swapped in since is not the refused one), then the existing cookieVerdictFor401 / invalidateAccount / one-nav path; other codes -> notDead with no probe. (2) Instances without the contract (other Spacebar servers, A/B until deployed): keep the /users/@me probe as the fallback. Decide how the client tells them apart (no code / non-JSON body -> probe, vs. an instance-capability flag); a plain 401 with code 0 from an old server must still probe. (3) Gateway 4004 carries no body code: stays on the probe. Mock tier + real-server tier (e2e-real) once A/B run #304.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-11-26 (Machloket Server session, from reading upstream Spacebar master; not verified here): stock Spacebar also answers 40001 for a refused or missing credential (upstream src/api/middlewares/Route.ts:139, DiscordApiErrors.UNAUTHORIZED), so 40001 means dead there too. Exception: upstream src/api/routes/oauth2/authorize.ts:202 throws 40001 with the session LIVE (the bot being authorized is already a member with cached permissions). Our fork dropped that site. So on unknown instances a 40001 from POST /oauth2/authorize is not a dead verdict: probe there. Code 0 is the Discord/no-contract shape (Discord answers {"message":"401: Unauthorized","code":0}). Upstream has no age lock (the 25062 case is fork-only). Deploy ping for A and B is in the server role Handoff.

2026-11-26 (Machloket Server, PR #306 378c89337, not yet on A/B): live-session access refusals that answered 401 (code 401) now answer 403 code 50001 Missing access: the six guild application-command routes (/applications/:app/guilds/:guild/commands[/:id]) when the app is not in the guild; GET /guilds/:id for a non-member; POST /guilds/:id/delete for a non-owner. Server rule: 401 + 40001 is the only dead-credential signal; remaining live-session 401s are server TASK-361 (invite join to an INTERNAL_EMPLOYEE_ONLY guild, webhook-message mismatch). At unit time: grep the client for 401 branches at these three sites and give each a 403/50001 path.

2026-12-22: RULED OUT, on merit (engineering call, from reading the code; nothing was built). The probe asks whether the session the account holds NOW is dead; 40001 answers only for the credential that one request carried. (1) Cookie accounts would have to keep the probe: the browser may hold a newer cookie than the refused request sent, and cookieVerdictFor401 has no second look for cookie accounts, so trusting the code could log out a session renewed in another tab. (2) Stock Spacebar has a live-session 40001 at POST /oauth2/authorize (note above), which the probe handles with no special case. (3) What is left to gain is one GET /users/@me when a header account's session dies, against a body read, a send-time credential snapshot and a per-route exception in the logout path. Reopen if a dead session is seen staying signed in because its probe got no answer (429 or 5xx). The three routes that moved from 401 to 403/50001 need nothing here: no client code branches on 401 there (searched src for status/code comparisons with 401), and nothing calls the guild application-command routes (searched applications/...commands, applications/...guilds, application-command).
<!-- SECTION:NOTES:END -->
