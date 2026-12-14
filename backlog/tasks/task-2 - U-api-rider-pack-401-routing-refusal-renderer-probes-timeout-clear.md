---
id: TASK-2
title: 'U-api rider pack: 401 routing, refusal renderer, probes, timeout clear'
status: Done
assignee: []
created_date: '2026-11-19T22:20:00Z'
updated_date: '2026-12-14T07:32:00Z'
labels:
  - u-api
  - deferred
dependencies: []
priority: medium
ordinal: 110
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Review riders from the #160-#163 rounds, none blocking. Fold into the 2c-2f units or the next apiFetch touch.

(a) 401 /login routing lacks `?redir` and does not skip when already on /login.
(b) One-refusal-renderer completion: discovery bare status (+ the discoveryPaging.test bare-500 pin), commands `n: reason`, inviteLink raw reason, `src/webpage/invite.ts:99` pre-auth landing status-only (decide deliberate-or-not), message.ts:2500 inline status-only Dialog (2d rider).
(c) Real-server probes (redirect:"error" landed on XHR/upload paths): Form.doFetch login redirects; wrong-password-401 shape on delete/disable/TOTP-verify (the client-side probe gate makes it safe).
(d) The 30s timeoutSignal also covers response-body reads and is never cleared — clear on settle.
(e) On 401: switch to another valid stored account or keep a return URL instead of always routing to /login.
(f) invite/template/oauth2 account pickers list accounts marked logged out — filter or mark (`src/webpage/invite.ts:47`, `src/webpage/templatePage.ts:43`, `src/webpage/oauth2/auth.ts:34`).
(g) S3-compatible CDNs 307-redirect upload PUTs — document/handle the redirect:"error" caveat on the channel.ts upload PUT.
(h) Comment riders: latch shared-across-tokens comment; resetUnauthorizedNavForTests comment drift.
(i) CHECK then disposition: the invalidateAccount stale-instance write rider — verify batch 2a's flip-all/save-through-last rework closed it.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
(j) 2e council review (PR #173): handleUnauthorized's navigation microtask (carryAccountsAcrossNavigation + pageNav.go in queueMicrotask, src/webpage/utils/apiFetch.ts) runs outside the try/catch, so a throw there leaves unauthorizedNavPending stuck true; put the whole probe->invalidate->navigate flow under one boundary and decide the state when invalidation succeeded but navigation threw.
(k) Specialuser.logout (src/webpage/utils/utils.ts) treats a 401 as a failure: a dead token retries 3 times, then shows the logout-error dialog before continue removes the account. A 401 from /auth/logout means the token is already dead; treat it as done (local removal) and skip the dialog. User-visible: confirm the copy/flow before changing.
(l) Same review, on (h): per-token probe dedup + re-check the active account before routing (a 401 for token B is dropped while token A's probe is in flight).

(m) PR #173 claude-review: timeoutMs:0 (saveProfile, exportUserData) means a server that never sends headers hangs the save/export forever (same as the old raw fetch); add a headers-only budget to apiFetch (e.g. headersTimeoutMs) so large bodies still stream.
(n) Same review, on (l): bot-token 401s (src/webpage/bot.ts guild list/leave) now start a /users/@me probe that holds the shared latch up to 10 s; invalidateAccount matches nothing, so the outcome is right, but a real user-token 401 in that window is absorbed.
(o) Test gap: getApiUrlsV1's two discoveryJson sites (/.well-known/spacebar, /policies/instance/domains) have no hang/fallback-within-budget pin; RED B covers only V2.
(p) Style: discoveryJson returns Promise<any>; narrow to Promise<unknown> at its three callers.

(f) partial: src/webpage/oauth2/auth.ts logged-out & ended-elsewhere account filtering landed in PR #308 (25bc4013, 2026-12-13, TASK-237); src/webpage/invite.ts and src/webpage/templatePage.ts remain.

2026-12-14 — PR #312 (9a454c48, head 5b0c438e) landed the remaining code/test riders and closed out already-shipped items:
- Landed in PR #312:
  - (a) partial: routeToLoginOnce() skips when already on /login or /login.html (returns LoginRoute "scheduled" | "already" | "on-login") and rolls back loginNavScheduled on throw.
  - (b): discovery.ts, inviteLink.ts, and interactions/commands.ts unified on refusalText / I18n.requestFailed; invite.ts:106 documented as status-only (?instance= link-author controlled); message.ts:2583 already used showRefusal.
  - (d)/(m): added headersTimeoutMs to ApiRequestInit/apiFetch (cleared in finally on headers settle) and wired it into exportUserData (timeoutMs: 0, headersTimeoutMs: API_TIMEOUT_MS); normal timeoutMs intentionally keeps covering body reads (pinned by apiFetch.test.ts:763).
  - (f): completed on invite.ts and templatePage.ts via shared isUsableAccount() in utils.ts + templatePage ended-elsewhere click guard.
  - (j): probeUnauthorized navigation microtask wrapped in try/catch, releasing unauthorizedPending on "on-login" or throw.
  - (o)/(p): discoveryJson narrowed to Promise<unknown> with runtime validation in getApiUrlsV2/getApiUrlsV1 + fake-timer hang/fallback pins for both getApiUrlsV1 discoveryJson sites.
- Audited and confirmed ALREADY SHIPPED on main before PR #312:
  - (g) channel.ts:4399-4401 upload PUT redirect:"error" caveat documented.
  - (h) apiFetch.ts:45-50, 131-135 comments updated for per-credential Map latch.
  - (i) utils.ts:3293-3374 invalidateAccount flips all live instances & saves once via last instance (rekeyGuard.test.ts:774-1007).
  - (k) utils.ts:955-957 Specialuser.logout treats 401 as ended and skips retries/dialog; apiFetch.ts:19 exempts /auth/logout.
  - (l) apiFetch.ts:57-59, 229-231, 284-287 per-credential latchKey + active-account re-check.
  - (n) bot.ts uses untagged headers so accountOf(init) is undefined and never starts a probe.
- Remaining open on TASK-2:
  - (a) `?goback=` + (e) 401 UX **RULING (Lila 2026-12-14):** Route confirmed 401 to `/login?goback=<current path>` (keep user on sign-in, never silently switch accounts); `(e)` auto-switch declined. Ready to implement.
  - (c) Real-server probes against machloket-server (e2e-real): Form.doFetch login redirects; wrong-password-401 shape on delete/disable/TOTP-verify.

2026-12-14 — PR #313 (28fd9555, head d1fb9e6f) completed the final two riders and closed TASK-2:

- (a): added loginTargetUrl() behind routeToLoginOnce() in src/webpage/utils/apiFetch.ts to preserve returnable app routes (with query/fragment) in /login?goback=<current path> while omitting ?goback= on bare /channels, /channels/@me, and non-app/auth/error routes; covered by unit tests (apiFetch.test.ts), mock e2e (e2e/session-401.spec.ts), and real-server e2e (e2e-real/api-auth-probes.spec.ts). (e) auto-switch declined per Lila 2026-12-14 ruling.

- (c): added real-server probes in e2e-real/api-auth-probes.spec.ts (3/3 passed) verifying zero 3xx redirects and HTTP 400 (sessions intact) across POST /auth/login, /users/@me/delete/, /users/@me/disable (50018), /users/@me/mfa/totp/enable/, /users/@me/mfa/totp (60008), and /users/@me/mfa/totp/disable (60008), plus Form.doFetch login and wrong-password Delete Account UI probes and real-server 401 -> /login?goback= round-trip.

- Folded all 4 carried lows from PR #312 (dataExport.ts export header flush verification, invite.ts vs templatePage.ts pre-auth comments, probeUnauthorized on-login latch bound comment, combineSignals fallback note).
<!-- SECTION:NOTES:END -->
