---
id: TASK-240
title: 'Review leftovers: messages, members, commands and sync'
status: Done
assignee: []
created_date: '2026-12-17T20:11:00Z'
updated_date: '2026-12-20T13:30:00Z'
labels:
  - review-lows
dependencies: []
priority: low
ordinal: 171920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Small leftovers from reviews of merged PRs, gathered here so they are visible. Each line was read against the code on 2026-12-17 and was still open then; the evidence is in brackets (shortened).

How to use it: a PR that touches one of these areas can take any of its lines. Tick a line when it ships (add the PR number) or when it is declined (add the reason). Check the line against the code first; a line marked "not confirmed" needs that most. The task is done when every line is ticked.

- [x] L003.1 channel send: Switch resend's url and the 401 handleUnauthorized site to call sendUrl() like the arm/wait sites do. [src/webpage/channel.ts:4714 defines sendUrl(), but resend still hand-builds the URL at :4718 and the 401 handlerUnauthorized site at :4747 builds this.info.api + '/channels/' + this.id + '/messages' inline] — PR #344 (`38c3af07`)
- [x] L006.1 channel send: Sentence-cap 'the send URL' in the rate-limit comment. [src/webpage/channel.ts:4763 comment still reads '. the send URL always has a window key:' — lowercase after the preceding sentence's period] — PR #344 (`38c3af07`)
- [x] L016.1 command autocomplete: When next touched, leave autocomplete fields (INTEGER included) at the default keyboard, same reasoning as NUMBER. [src/webpage/interactions/commands.ts:1294-1296 still sets inputMode 'numeric' for INTEGER fields with autocomplete when min_value >= 0, pinned by autocomplete.test.ts:851-857 — a numeric pad on an autocomplete text ...] — PR #344 (`38c3af07`)
- [x] L017.2 command autocomplete: Add the two missing inputMode pins: NUMBER+autocomplete with a positive min_value, and INTEGER autocomplete without min_value. [src/webpage/interactions/autocomplete.test.ts:848-898 has six inputMode pins but none for NUMBER + autocomplete with a positive min_value (only min 0) and none for INTEGER + autocomplete without min_value] — PR #344 (`38c3af07`)
- [x] L008.1 command composer: Assert forgetChannel was called with the channel and that the typebox watch was actually removed (spy watch, dispatch input, assert not called). [src/webpage/commandSubmit.test.ts:68-94 — the off-focus test stubs forgetChannel as a bare vi.fn() and never asserts it was called with the channel, and the typebox it mounts (:71-74) gets no watch/spy so watch ...] — PR #344 (`38c3af07`)
- [x] L009.1 command composer: Reword the dropCommandState comment to say it mutates the shared typebox but only removes a watch it added itself. [src/webpage/channel.ts:2390-2391 comment still says 'Safe on an unfocused channel — it touches no state another channel owns', while dropCommandState (:2392-2398) removes listeners from the shared #typebox] — PR #344 (`38c3af07`)
- [x] L010.1 favorites sync: Consider returning an identical in-flight save's promise instead of chaining a duplicate run. [src/webpage/favorites.ts:568-577 — saveNetwork chains on this.syncChain unconditionally; there is no return of an identical still-pending run] — PR #344 (`38c3af07`)
- [x] L011.1 favorites sync: Fold the duplicated chain plumbing into one private enqueueSync(fn) helper. [src/webpage/favorites.ts:573-576 and :705-710 repeat the same prev/run/syncChain bookkeeping in saveNetwork and setup; no enqueueSync helper exists] — PR #344 (`38c3af07`)
- [x] L012.1 favorites sync: Add a test pinning that the boot sync joins the same queue as saveNetwork. [src/webpage/favorites.test.ts has no test holding the boot GET and calling saveNetwork to assert a single outstanding request (grep for setup/boot finds only the test/setup import)] — PR #344 (`38c3af07`)
- [x] L021.2 gateway auth: Add header assertions (no Authorization on rejections, present on the rotated case) and a tryUpdateLocal pin to the READY auth_token tests. [src/webpage/gatewayPipeline.test.ts:644-705 — the three READY auth_token tests assert userinfo.token/json.token only, with no Authorization-header check on user.headers and tryUpdateLocal stubbed (:655, :675, :695) ...] — PR #344 (`38c3af07`)
- [x] L022.1 gateway auth: Extract a headerAccountReady(origin, sessionId, authToken) helper inside the describe. [src/webpage/gatewayPipeline.test.ts:645-704 — the three READY tests each repeat captureRequests + readyUser + the header-account Object.assign + readyFrame + gottenReady; no shared helper exists] — PR #344 (`38c3af07`)
- [x] L026.1 group DM names: Add a test that a custom-named group keeps its name and span across addRec and removeRec. [src/webpage/groupUpdate.test.ts:82-93 covers only an unnamed group's refresh; 'Book club' appears only in the updateChannel rename test (:75-79), so deleting the guard at direct.ts:554 would pass every test] — PR #344 (`38c3af07`)
- [x] L027.1 group DM names: If it ever matters, store whether the server sent json.name so the unnamed check is exact. [src/webpage/direct.ts:541, :560, :573 — 'unnamed' is still judged by this.name === this.defaultName(); no flag recording whether the server sent json.name exists] — PR #344 (`38c3af07`)
- [x] L018.1 invite switcher: Align the comment with the api arm's actual width (live in both branches) or build the predicate from joinable. [src/webpage/invite.ts:166-171 — matchesInvite's sameApi arm is unconditional, but the rewritten comment at :160-164 still scopes it to 'when the invite's instance resolved only by api (the fallback above)' although ...] — PR #344 (`38c3af07`)
- [x] L019.1 invite switcher: Seed a second unrelated account (different wellknown and api) and keep the length-1 check so a widened predicate fails. [src/webpage/inviteSameApiSwitcher.test.ts:14-33 seeds only bob (the api-matched account), so the length-1 check (:71-74) would still pass with a predicate widened to () => true] — PR #344 (`38c3af07`)
- [x] L020.1 invite switcher: Restore the replaceState URL and unmount the page in afterAll for consistency with the other invite tests. [src/webpage/inviteSameApiSwitcher.test.ts:60-63 — afterAll restores fetch and localStorage only; the history.replaceState URL (:13) and the mounted page are left as-is] — PR #344 (`38c3af07`)
- [x] L001.1 markdown rendering: Drop the dead else that re-sets a.textContent in the <url> stdsize branch so it matches the bare-URL branch. [src/webpage/markdown.ts:846 sets a.textContent = build before the branch, and the else { a.textContent = build; } at :853-856 inside if (!stdsize) is still there; the bare-URL branch (:691-698) has no such else] — PR #344 (`38c3af07`)
- [x] L002.1 markdown rendering: Add an href-is-null assertion to the <url> stdsize preview test to pin the inert preview like the masked-link test. [src/webpage/markdown.test.ts:485-489 ('keeps an explicit URL link's words') asserts only textContent; the masked-link test above it (:479-483) already asserts getAttribute('href') is null] — PR #344 (`38c3af07`)
- [x] L013.1 message actions: Extend the poll pin with a context-menu edit assertion and an editLast skip case so a surface bypassing the predicate is caught. [src/webpage/threadMessageActions.test.ts:81-85 — the poll pin asserts canEdit() only; no menu(pollMessage, I18n.message.edit()) assertion and no editLast() (channel.ts:1834) skip case] — PR #344 (`38c3af07`)
- [x] L014.1 message actions: Assign a minimal as-polljson object instead of the double cast so the fixture stays type-checked. [src/webpage/threadMessageActions.test.ts:83 still double-casts: (pollMessage as unknown as {poll: unknown}).poll = {question: {text: "Lunch?"}}] — PR #344 (`38c3af07`)
- [x] L015.1 message actions: Move the poll fixture to a plain guild-text channel as the more representative case. [src/webpage/threadMessageActions.test.ts:82 builds the poll message via threadChannel(OPEN), whose default type is 11 (thread), though polls typically live in plain guild-text channels] — PR #344 (`38c3af07`)
- [x] L030.1 message fetch: Swap the mockRejectedValueOnce safety net for a bare spy to state the intent plainly. [src/webpage/historyFetch.test.ts:345-353 — the non-snowflake test still uses spyOn(fetch).mockRejectedValueOnce as a safety net before the call-count assertion] — PR #344 (`38c3af07`)
- [x] L031.1 message fetch: Add a .catch (or constructor shape validation) at the three getmessage then-sites in the next message.ts-area PR; note the open TASK-235 BigInt-hardening sweep is adjacent but scoped to parse sites. [src/webpage/message.ts:1258, :1453 and :1935 — the three getmessage(...).then sites still have no .catch, so a throw inside the Message constructor on a malformed ok answer rejects unhandled] — PR #344 (`38c3af07`)
<!-- SECTION:DESCRIPTION:END -->
