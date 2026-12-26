---
id: TASK-350
title: Review lows for keyboard menus, panels and account pickers (PRs 457, 458)
status: Done
assignee: []
created_date: '2026-12-24T18:49:42Z'
updated_date: '2026-12-26T20:56:22Z'
labels:
  - review-lows
  - accessibility
dependencies: []
priority: low
type: bug
ordinal: 274960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
All low, from the reviews of TASK-326 (PR #457). The keyboard click worked out twice, the empty aria-label and the cut emoji were done in PR #458; the switcher logOut() rejection catch was done in PR #460.
- enterPanel's key listener stays until the next key press after the menu has closed.
- A server's row drawn anew while its menu is open doesn't get the focus back (no findRebuilt there). Channel's findRebuilt always gives the row's first button.
- Pins opened with the mouse, then the menu key on a pinned message: Escape leaves the focus on nothing.
- Escape for every panel now yields only to layers opened after it. Test a profile opened over settings: it should close before they do. A page panel opened behind a dialog by key would close before the dialog.
- serverHeader.ts: aria-expanded while the menu is open (from PR #439).
- Firefox: a real key press on a menu is unverified, as Playwright's Firefox sends no contextmenu for it.

From the review of TASK-349 (PR #458):
- AccountSwitcher.show enters the switcher through enterMenu, which names it after the pressed button, and then names it again. Split the search for the opener out of enterMenu.
- The Switch accounts item (localuser.ts) casts document.activeElement; check instanceof HTMLElement.
- The account rows are built in three places: templatePage.ts, oauth2/auth.ts and utils/switcher.ts. Share one builder.
- AccountSwitcher.show never settles when it is closed without a pick. No caller needs it yet.
- The bot's server picker repeats its heading as an aria-label; aria-labelledby would follow the heading.
- No keyboard test for the log-in-or-create row of the bot's account picker, nor for the switcher's Create account row.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
From the review of TASK-346 and TASK-347 (channel.ts, forumSearch), read from the code, not reproduced:
- A live redraw that steps back a page, or starts the list again, while the focus is on Next or Back drops it: only the buttons with data-filter, or a page turn under way, are followed there.
- The sort menu and the menu of all tags give enterMenu no way to find their button drawn anew: a live redraw while one is open leaves the focus on nothing when it closes. data-filter finds the button.

From the review of PR #459 (channel.ts, forum list and tag dialog; all low):
- saveTags returns early for any tagSave, not only its own edit. Only one edit can exist during a save today; say so or check it.
- The tag comparison depends on order: a server list that is not sorted can cost one PATCH that changes nothing.
- pressed stays set when a page turn never draws (findMatches rejects); a much later redraw could then move the focus to Next or Back.
- openTagDialog relies on open() running before Dialog.show is spied, with no comment; open() leaves the dialog shells in the page.
- The no-request checks wait a fixed 50 or 300 ms (can pass falsely on a slow runner; same pattern as the rest of the repo).

From the review of PR #460 (TASK-352, utils/utils.ts and utils/switcher.test.ts; all low):
- The stopPropagation guard for closeIfOutside is inline in Specialuser.logout; if a second dialog opened from a menu needs it, consider a Dialog option (e.g. keepMenus: true).
- The failed log-out dialog background stops every bubbling click; narrow it to what closeIfOutside needs if a future document click listener ever needs to see clicks inside it.
- switcher.test.ts teardown dispatches a synthetic window Escape keydown to clear ignoreHeldKey state; if heldKey exposes a reset, call that directly, and align the ?inline @ts-expect-error comment wording.

From the review of PR #462 (TASK-335, src/webpage/channelDrag.test.ts; all low):
- The "lower thread under the label" case uses below = 95 (which already passed before the fix); a value like 120 or a clearer case name would better match "lower thread".
- Optional voice-channel case (type: 2 with voice_enabled) covering the voice-users div below .channelbutton.
- Move the inline manager Member/permission stub (~15 lines) into a reusable manager(g) helper next to guild()/chan().
- Await and assert the drop PATCH in the new parameterised test (vi.waitFor(() => expect(sent).toHaveLength(1))).

From the review of PR #463 (TASK-38, src/webpage/test/setup.ts, setup.test.ts, swRefreshAccount.test.ts; all low):
- Document in setup.ts that clearStorageOnce relies on Vitest isolate: true (or key the mark per-file).
- Export STORAGE_CLEARED from setup.ts and import it in setup.test.ts instead of re-declaring Symbol.for.
- Reword the last setup.test.ts test name/comment since it does not distinguish a globalThis guard from a module-local flag.
- Optional: extract the repeated userinfos snapshot/restore (swRefreshAccount, accountSwitchEnded, apiFetch, accountRemove) into a shared helper in test/setup.ts.
- Optional: note that IndexedDB, Cache Storage, and cookies still persist across sequential test files in the same BrowserContext.

From the review of PR #464 (TASK-353, src/webpage/utils/removeAni.test.ts; all low):
- Tighten the clearTimeout assertion (removeAni.test.ts:143-155) to verify the specific timer ID returned by setTimeout rather than toHaveBeenCalled().
- Optional note: fire-and-forget removeAni callers still surface unhandled non-AbortError rejections (intentional), and the 20ms/15ms real-time animation/timeout tests are the first places to check if slow CI ever flakes.

PR #465 (TASK-354/355, switcher & contextmenu z-index):
- (Low) Check or document that .contextmenu z-index of 150 now sits above normal dialogs (102), #loading, .inboxMenu, .emojiPicker, and .fixedsearch app-wide.
- (Low) Consider a visual busy style for .logoutButton[aria-busy="true"] so ignored row clicks during a logout are explained.
- (Low) Simplify lastShow type in switcher.test.ts to ReturnType<AccountSwitcher["show"]>, and consider resetting it per test.
- (Low) Add a comment in switcher.test.ts linking the 3 and 6 fetch counts to logout()'s 3-try loop.

PR #466 (TASK-356, Dialog onhide sweep):
- (Low) Add a comment for, or share, the window Escape dispatch in the three afterEach blocks (buildservers.test.ts, discoveryPaging.test.ts, groupCreate.test.ts).
- (Low) Optionally move the dismiss table and the settle probe into src/webpage/test/.
- (Low) Note in dropGuildOntoGuild (buildservers.test.ts) why it calls the listener directly rather than using dragAt.

PR #467 (TASK-233, membersView marker reuse):
- (Low) Decide whether to fix the close->reopen race so the view isn't left open without a marker, together with searchView.
- (Low) Make the marker reuse branch consistent between membersView and searchView (skip vs replaceState), and loosen the test's replaceSpy payload check to match.
- (Low, optional) Move the shared marker-seat and skip-landing logic into historyMove.ts.

PR #468 (TASK-115, Bot.InviteMaker):
- (Low) Pull the duplicated expectedUrl/urlSpan test helpers in bot.test.ts into one shared helper.
- (Low) Optionally make urlSpan() less dependent on scanning every span in the document.
- (Low, informational) The hasDeny button path is not covered by InviteMaker tests (unreachable from InviteMaker today).

PR #469 (TASK-79, shared Unicode-aware initials):
- (Low) Drop the dead Intl.Segmenter guard/fallback in utils/initials.ts, or make it the shared grapheme helper reused by markdown.ts:32 and panelFocus.ts:67.
- (Low) Pin the punctuation behaviour change ('C++ Club', 'Foo-Bar') at the emoji, sticker, and invite sites in a test.
- (Low) Remove appInitial's unused fallback parameter unless a caller is planned.
- (Low, pre-existing) Consider also stripping curly-apostrophe possessive and trailing 's in guildInitials.

PR #470 (TASK-116, streamedLists.test.ts):
- (Low) Strengthen the page-2 check at streamedLists.test.ts:373 so it also confirms the first row is u51, not just that 50 rows are present.

PR #472 (TASK-357, login.ts/register.ts/bootLoginDismiss.test.ts):
- (Low) Optionally move the non-dismissible transparent-backdrop pattern into a Dialog option shared by login, register, and changelog.
- (Low) Optionally limit the solidBackground removal to the locked case (trasparentBg && handle).
- (Low) Reword the comment at register.ts:66 so it is not tied only to the boot-switch caller.
- (Low) Optionally assert after each dismiss attempt in the last two checks of bootLoginDismiss.test.ts.

PR #473 (TASK-86, rawFetch.test.ts):
- (Low, optional) Reword the WINDOW comment rationale so it notes that unlike fetch (, window . fetch never shows up in prose.

PR #471 (TASK-106, settings.ts/role.ts/user.ts):
- (Low) In role.ts:370, catOptions.vsmaller = true is set after options.addOptions(catLabel) has already rendered the child once, so the first render titlediv does not get vsmaller until the parent re-renders.
- (Low) addContainerClass has no matching remove helper if a toggled container class is ever added later.

PR #474 (TASK-144, vite.config.js/e2e/csp.spec.ts):
- (Low, optional) Preview origin/port (localhost:4173) is still hardcoded across other e2e files (e2e/fixtures.ts, e2e/mock/index.ts, e2e/embeds.spec.ts, e2e/login-layer.spec.ts, e2e/full-storage-login.spec.ts, e2e/two-tab-rekey.spec.ts); consider one shared source of truth (e.g. MOCK_INSTANCE_ORIGIN) if moving off 4173 later.

PR #475 (TASK-166, accountHeaders.test.ts):
- (Low) Add positive `string | undefined` assignment pins beside the two `@ts-expect-error` pins for `maybeMixedJson["Content-Type"]` and `conditionalReplacedCt["Content-Type"]` so a removed property does not falsely satisfy `@ts-expect-error`.
- (Low) Replace `expect(asInit).toBe(maybeReason)` with a real runtime check (e.g. `expect("x-audit-log-reason" in maybeReason).toBe(false)`).
- (Low, optional) Split the `deriveHeaders` type-level pins out of the "account uid tagging" `it` block into their own `it`.

PR #476 (TASK-89, rateLimitWindows.ts/rateLimit.ts/rateLimitWindows.test.ts):
- (Low) Document that readBodyBounded cache hits ignore ms/maxBytes, or drop ms/maxBytes from the exported signature.
- (Low) Note in fetchRetryOnce JSDoc that slow 429 bodies (>1 s) now reuse the cached null from armRateLimitFrom429 instead of getting a second clone/read window.
- (Low) Remove the < 1000 ms wall-clock assertion in the byte-cap test in rateLimitWindows.test.ts (or raise ms to e.g. 60_000 so timeout cannot be confused with the cap).
- (Low) Comment where the pulls <= 8 bound comes from in rateLimitWindows.test.ts.

PR #477 (TASK-133, settingOverlay.ts/netUtils.ts/sessionOnlyNavigation.test.ts/full-storage-login.spec.ts):
- (Low) Reconsider the 10 s APP_RELOAD_TTL_MS in settingOverlay.ts for slow reloads (e.g. 30-60 s), or document why 10 s was chosen.
- (Low) Tie the e2e 15_000 expired-marker age in e2e/full-storage-login.spec.ts to APP_RELOAD_TTL_MS with a comment, or use a clearly larger margin (e.g. 10 * 60_000).
- (Low) Drop the unused default parameter on writeAppReloadMarker (settingOverlay.ts) or the explicit window.location.href argument in netUtils.ts.
- (Low) Split the order-dependent TTL unit test in sessionOnlyNavigation.test.ts into separate it blocks and align the boundary comment.
- (Low) Mirror the <a href> / window.open navigation caveat from navigationGuard.test.ts in pageNav.go JSDoc (netUtils.ts).

PR #478 (8f59c750) resolved all PR #469 (initials.ts) lows above. New optional low from PR #478:
- (Low, optional) Decide whether a guild whose initials come out empty (e.g. a guild named 's) should fall back to the raw name's first grapheme instead of rendering a blank icon.

PR #479 (63d3bc4d) resolved PR #463 (setup.ts/setup.test.ts) lows above (except the optional userinfos snapshot helper). New lows from PR #479:
- (Low) Simplify the third test Symbol.for(Symbol.keyFor(...)) round-trip and duplicated registry assertion in setup.test.ts, or comment on why it is there.
- (Low) Replace toMatch(/\S/) with toBeTypeOf("string") or toBeDefined() in setup.test.ts.
- (Low) Reword the last test name in setup.test.ts so marking globalThis is credited to setupFile load rather than the repeat call.

PR #480 (72536f58) resolved all PR #475 (accountHeaders.test.ts) lows above. New lows from PR #480:
- (Low) Move the runtime deriveHeaders assertions (withExtra toEqual, "Content-type" in withoutJson, withoutJson.Authorization) into the describe("deriveHeaders") block so account uid tagging checks only accountUidOf.
- (Low) Rename the deriveHeaders test so the name covers its runtime checks as well as typing.

PR #481 (bf9d6e94, 0531c478) resolved PR #471 (vsmaller) and PR #462 (channelDrag.test.ts) lows above. New optional lows from PR #481:
- (Low, optional) Add a channel = false RoleList test or comment noting vsmaller on the non-channel path.
- (Low, optional) Guard unknown permission names or share bits() in channelDrag.test.ts manager(g).
- (Low, optional) Consider returnFromSub() cleanup in settings.ts if needed later.

PR #482 (4a5b841a) resolved PR #464 (removeAni.test.ts), PR #468 (bot.test.ts), PR #470 (streamedLists.test.ts), PR #479 (setup.test.ts), and PR #480 (accountHeaders.test.ts) lows above. New optional lows from PR #482:
- (Low, optional) Restore Symbol.for(Symbol.keyFor(...)) round-trip in setup.test.ts test 3 if registry identity needs pinning.
- (Low, optional) Drop the unused instance parameter from expectedInviteUrl in bot.test.ts.

PR #483 (00851f95) resolved PR #476 (rateLimitWindows/rateLimit) and PR #477 (settingOverlay/netUtils/sessionOnlyNavigation/full-storage-login) lows above. New optional lows from PR #483:
- (Low, optional) Spell out in pageNav JSDoc that accounts added post-load are not carried by plain links.
- (Low, optional) Extract an optional mockClock() helper in sessionOnlyNavigation.test.ts.

PR #484 (9ac6ab99) resolved PR #460 (heldKey/switcher), PR #465 (contextmenu z-index/logout busy CSS/switcher.test.ts), PR #466 (dialogDismiss helper/dropGuildOntoGuild JSDoc), PR #472 (register.ts/bootLoginDismiss.test.ts), and PR #473 (rawFetch.test.ts) lows above. New optional lows from PR #484:
- (Low, optional) Add a short JSDoc on settledWithin in src/webpage/test/dialogDismiss.ts noting it is the shared settle-race helper; consider adopting across other test files later.
- (Low, optional) Optional source scan ensuring ...ForTests exports are only imported by *.test.ts files.
- (Low, optional) Document or switch DIALOG_DISMISSERS Escape dispatch from backdrop to document.activeElement ?? bg.
- (Low, optional) Replace lastShow! non-null assertion in switcher.test.ts with expect(lastShow).toBeDefined().

PR #485 (TASK-82, 3364218c) review lows:
- (Low) In User.prototype.buildpfp (src/webpage/user.ts), remember URLs that already fired error for this pfp (e.g. local Set) so a global avatar that failed before Member.resolveMember returned is not retried; add a test.
- (Low) Add a direct unit test in createImg.test.ts pinning safeImgUrl("") === null.
- (Low) Split the two-case test in brokenImageFallback.test.ts into two it blocks.
- (Low) Use exported safeImg type instead of repeating the inline setSrcs cast in brokenImageFallback.test.ts.

PR #486 (376749d4) resolved PR #459 (saveTags/editTags sorting + try/finally, drawPage pressed cleanup, openTagDialog .background cleanup + comment), TASK-346/347 (sort/allTags enterMenu rebuilt callbacks, live redraw step-back/refilter Next/Back focus preservation), and PR #458 (localuser/contextmenu/switcher activeElement instanceof HTMLElement, bot server picker aria-labelledby) lows above. New optional lows from PR #486:
- (Low, optional) Extract the repeated Next/Back focus check in channel.ts renderDiv into a small local helper (e.g. pageButtonFocus).
- (Low, optional) Decide whether a rejected forum page turn should roll back offset and re-enable Next/Back (or show a refusal), and comment the "post 35" expectation in forumLiveList.test.ts.
- (Low, optional) Strengthen the rejected-turn focus assertion in forumLiveList.test.ts to expect document.body and use vi.waitFor instead of await Promise.resolve().
- (Low, optional) Add a one-line comment on the off-screen Sort fallback when both paging buttons are disabled in channel.ts.
- (Low, optional) Consider extending namePanel (panelFocus.ts) with an aria-labelledby variant rather than inlining role/aria-labelledby in oauth2/auth.ts.

PR #487 (TASK-11, TASK-114, 50eca19f) review lows:
- (Low) Comment in src/webpage/markdown.ts:940-949 that pushing later real mentions past the 100-lookup cap is an accepted trade-off.
- (Low, optional) Optionally exempt negative-cache hits from mention budget via a public Localuser.hasCachedMiss(id).
- (Low) Add .catch(() => {}) (or await) on guild.resolveMember(user).then(...) in src/webpage/markdown.ts:961 so rejections do not escape the try block.
- (Low) Give the duplicate-mention test stub in src/webpage/markdown.test.ts a userMap and drop userMap?. in src/webpage/markdown.ts:941.
- (Low) Add tests in src/webpage/userResolve.test.ts for an in-flight 404 resolving after rebuildGen changes and for a user arriving in userMap while a 404 is in flight.

PR #488 (TASK-140, 142bfd65) review lows:
- (Low, optional) Export a shared interactionPosts(mockInstance) helper from e2e/fixtures.ts and reuse it in modal-validation.spec.ts, modal-server-errors.spec.ts, phone-layout.spec.ts, select-sheet.spec.ts, and single-select-sheet.spec.ts.

PR #489 (4bd98537) resolved PR #457 (enterPanel key listener cleanup, serverHeader aria-expanded), PR #458 (enterFromTrigger split), PR #484 (dialogDismiss settledWithin JSDoc + activeElement Escape, switcher.test.ts lastShow assertion), and PR #486 (forum pageButtonFocus helper, rejected page-turn rollback + comment + vi.waitFor, off-screen Sort comment, namePanel aria-labelledby) lows above. New optional lows from PR #489:
- (Low) Stop onReject firing twice on a nested flipPage(-25) rejection in channel.ts, or guard the callback idempotently.
- (Low) Decide whether a failed step-back during a live redraw (drawPage(true)) should restore the empty page offset, and document or adjust it.
- (Low) Add a test in forumLiveList.test.ts for the rejected recursive flipPage(-25) rollback path.
- (Low) Return focus to the pressed Next/Back button after a rejected forum page turn, or add a one-line comment in flip explaining why focus stays on body.
- (Low) Make openMenuElm local to setServerHeader in serverHeader.ts, drop the dead hasAttribute check, and document in Contextmenu.onClose JSDoc that it only fires for menus closed via closeMenu/declareMenu.
- (Low) Add an import-cycle comment on serverHeader.ts importing contextmenu.js.

PR #490 (TASK-230, 79e67e83) review lows:
- (Low) Update CLAUDE.md:26, README.md:9, and vite.config.js:51 comment so the dev-server command uses npm run dev -- ... or passes --configLoader native.
- (Low) Add a short comment near top of vite.config.js noting the --configLoader native constraint (import.meta.dirname, explicit-.ts type-strippable imports).
- (Low, optional) Declare engines.node (>=24) in package.json.

PR #491 (TASK-298, bc305298) review lows:
- (Low) Handle a file paste while focused on a command file-option <input type="file"> (let it fall through or feed option.pick instead of showing filesNotInCommand) and add a test.
- (Low) Scope clearSendError() on leaving command mode to the refusal alert, or document that clearing every send alert is intended.
- (Low) Use filesNotInCommand instead of pickedFilesNotTaken when the upload picker refuses files only because a command started while it was open.
- (Low, optional) Derive the paste/picker refusal message from one Channel helper instead of repeating part of takesFiles().
- (Low, optional) Share the common command-teardown steps between the !out branch in startCommand and restoreComposer.

PR #492 (ec59efe7) resolved PR #485 (user.ts failedSrcs, createImg.test.ts safeImgUrl(""), brokenImageFallback.test.ts split + safeImg type) and PR #487 (markdown.ts resolveMember .catch + drop userMap?. + mention cap comment, userResolve.test.ts race tests) lows above. New lows from PR #492:
- (Low) Document, or handle, the case where a failed still-frame src is the one recorded in failedSrcs (src/webpage/user.ts:957).
- (Low) Replace the two await Promise.resolve() calls in the "plain member" test in src/webpage/brokenImageFallback.test.ts with drain() or a positive wait.
- (Low, optional) Consider logging (e.g. console.debug) in the empty .catch of guild.resolveMember in src/webpage/markdown.ts.

PR #493 (TASK-159, 2c2e7f5e) review lows:
- (Low) Check/document the wider reach of global button[aria-busy="true"] / button:disabled[aria-busy="true"] CSS (cursor: progress, pointer-events: auto) on existing disabled-and-busy buttons (backupCodes, localuser data export, authorizedApps deauthorize, switcher logout), ensuring no class-scoped :hover fires while disabled+busy.
- (Low) Remove the now-duplicate .accountSwitcher .logoutButton[aria-busy="true"] rule in src/webpage/public/style.css:6825-6828 (or comment why it stays).
- (Low, optional) Note/consider busy state for traditionalSubmit forms and forms without submitText if any use submitHeaders or slow endpoints.
- (Low) Add an aria-busy test for the fetchURL === "" / onSubmit path in src/webpage/formSubmit.test.ts, and clean up the leftover PopUp in the "shows a visible error" test.

PR #494 (TASK-358, 6fdc0b22..cc2164c3) resolved all 5 PR #491 lows above (pasteIsForComposer skips enabled file inputs + e2e/unit tests, clearSendError documented, Channel.fileRefusalMessage() shared by paste and upload picker, Channel.finishCommandUi() shared by startCommand and restoreComposer). New lows from PR #494:
- (Low) Point panelChannel fixture in src/webpage/nsfwPanel.test.ts at Localuser.prototype.clearChannelFocus (matching liveNsfwChannel) so the NSFW panel Yes-button reopen path exercises the real collect path.
- (Low) Document (comment or follow-up task) in src/webpage/channel.ts that a live parent NSFW flip relies on the thread receiving its own CHANNEL_UPDATE before an open thread re-gates.
- (Low) Add an automated test covering the upload-picker fileRefusalMessage path in src/webpage/index.ts:909-916 (command mode starting while the picker is open).

PR #495 (c2078a84) resolved PR #490 (CLAUDE.md/README.md/vite.config.js dev commands + native-loader comment, package.json engines.node >=24) and PR #493 (global busy-button CSS audit/comment, scoped :hover/:focus-visible on .oauthDeauthorizeButton and .accountSwitcher .logoutButton, removed duplicate .logoutButton[aria-busy] and redundant cursor: pointer, Form.syncBusy JSDoc note, formSubmit.test.ts no-URL aria-busy test + PopUp cleanup, interactionStates.test.ts busy-button test) lows above. New lows from PR #495:
- (Low) Sync package-lock.json so its root packages[""] entry has "engines": {"node": ">=24"}.
- (Low) Tighten the busy-capable hover/focus-visible assertion in src/webpage/interactionStates.test.ts using splitSelectors so each :hover and :focus-visible part is checked individually.

PR #496 (7b969bd6) resolved all remaining PR #489 (forum rejected-turn focus return + recursive flipPage(-25) test/comment + live-redraw rollback comment, serverHeader local openMenuElm/onclick guard + cycle comment, Contextmenu.onClose JSDoc), PR #492 (user.ts failedSrcs note, brokenImageFallback positive getpfpsrc wait + drain, markdown.ts console.debug), PR #494 (nsfwPanel real clearChannelFocus, channel.ts thread NSFW update comment, composer-drop-target upload-picker command-refusal e2e), and PR #495 (package-lock.json engines.node >=24, interactionStates splitSelectors per-part hover/focus-visible check) lows above. New optional lows from PR #496:
- (Low) Add a test in src/webpage/utils/viewKeys.test.ts that a late close from a previous setServerHeader arming does not reset aria-expanded while the new arming menu is open.
- (Low, optional) Split the failedSrcs comment sentence in src/webpage/user.ts:949-951 for readability.

PR #497 (TASK-359/TASK-348, ebe4a34a) review lows:
- (Low) In src/webpage/channelBuild.test.ts ('tryfocusinfinate's focus does not reopen...'), wait for expect(channel.getMessages).toHaveBeenCalled() before calling clearChannelFocus() so the test actually enters focus() instead of abandoning right after getDiv().
- (Low) Document in Channel.focus() opts JSDoc that openIfClosed: false without genid drops the call when any newer build (including the same channel's) bumps Channel.genid.
- (Low, optional) Extract the repeated gid === Channel.genid && this.localuser.channelfocus === this check in src/webpage/channel.ts into a small private helper (e.g. isCurrentBuild(gid)).
- (Low, optional) Give await sawAfter in e2e/rail-keys.spec.ts a bounded wait with a clear failure message.

PR #498 (TASK-162, 922caa91..1538a51d) review lows:
- (Low) Document (or mitigate) older builds silently dropping object-shaped pendingLogouts during a deploy/rollback in docs/design/token-storage.md.
- (Low) Comment the legacy-base merge case in src/webpage/utils/storage/accountsRebase.ts (mergePendingLogouts3Way) where a new orphan can take an upgraded side's attempt count.
- (Low) Rename the 're-populates cookieModeHosts...' test in src/webpage/cookieLogin.test.ts and update its comment (second half clears :3002 via slotHasCookieAccount, not a cap).
- (Low) Import PENDING_LOGOUT_MAX_ATTEMPTS / PENDING_LOGOUT_MAX_AGE_MS in tests (src/webpage/cookieLogin.test.ts) or stop exporting them from src/webpage/utils/utils.ts.
- (Low) Export isSafeKey from src/webpage/utils/storage/accountsRebase.ts and reuse it in validPendingLogouts (src/webpage/utils/utils.ts) instead of duplicating the inline key check.

2026-12-26 cleanup: verified all unchecked items against main and split remaining open items into single-PR same-area cards:
- TASK-364: Review lows: pending logouts and account storage (PR #498) — 5 items
- TASK-365: Review lows: keyboard menus, panels and account pickers (PRs #457, #458, #496) — 7 items
- TASK-366 (Deferred): Verify real menu key press on a context menu in Firefox (PR #457)
- TASK-367: Review lows: channel build, drag and rail-keys (PRs #481, #497) — 5 items
- TASK-368: Review lows: membersView and searchView history markers (PR #467) — 3 items
- TASK-369: Review lows: test harness and e2e helpers (PRs #463, #474, #482, #483, #484, #488) — 7 items
- TASK-370: Review lows: initials, RoleList/settings, markdown cache and pfp comments (PRs #478, #481, #487, #496) — 5 items
Dropped as already shipped on main: PR #457 enterPanel key listener / serverHeader aria-expanded (PR #489); PR #458 enterFromTrigger split (PR #489), localuser activeElement instanceof HTMLElement (PR #486), bot server picker aria-labelledby (PR #489 namePanel); PR #463 STORAGE_CLEARED export / isolate:true doc / persistent-stores note (PR #479); PR #481 role.ts vsmaller (PR #481); PR #484 settledWithin JSDoc and DIALOG_DISMISSERS activeElement Escape (PR #489); PR #487 markdown.ts mention cap comment (PR #492). PR #483 pageNav JSDoc low is being resolved in TASK-130.
<!-- SECTION:NOTES:END -->
