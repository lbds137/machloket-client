---
id: TASK-399
title: 'Review lows: remaining UI, settings, MFA test helpers, and PR #541 follow-ups'
status: Done
assignee: []
created_date: '2026-12-28T07:37:44Z'
updated_date: '2026-12-28T11:46:48Z'
labels:
  - review-lows
  - ui
dependencies: []
priority: low
type: chore
ordinal: 323960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Remaining unbuilt/optional items split from closed TASK-395 (PR #541, db04e987) plus PR #541 r1 PASS (0M/6L) lows:

From TASK-395 (remaining optional/unbuilt):
- Deduplicate capturePrompts/stubUserSettings/makeSettingsUser across mfaFormRetry.test.ts and changeUsernameForm.test.ts; optional mfa_enabled=false label-span cleanup.
- Migrate backupCodes/login/register to .aboveOverlay or document exclusions, and decide/comment #loading + #recoveryBanner in VERIFY_EMAIL_COVERED.
- Share change-email form builder between verifyEmailScreen.ts and localuser.ts; propagate or comment stale localuser.user.verified after 400 -> /users/@me re-check; tighten verifyEmailScreen.test.ts gottenReady test, add untimed upload 403 test, and add e2e mock spec for REQUIRE_VERIFIED_EMAIL.
- Optional openInNewTab(a) helper in utils/, confirmDialog helper for backupCodes/authorizedApps.
- Optional normalizeVerificationLevel move out of utils/refusalText.ts, share 50009 short-circuit in commands.ts, note/decide stored level 4 save behavior, and add unit tests for thread-from-message, forum post create, poll vote/expire, and context-command 50009 paths.
- e2e/session-401.spec.ts: verify phone/width clip assertions; e2e coverage for channel.focus 404 when target deleted without MESSAGE_DELETE; optional re-read MFA factor at submit time; optional move of 429 message-edit/thread-rename tests out of automodAlerts.test.ts.
- Optional RoleList non-channel test/comment, returnFromSub cleanup, hasCachedMiss mention-budget exemption, and .friendTab --tab-pad-x scoping.
- From TASK-365/367/376: Channel.contextmenu.findRebuilt byClass fallback / forum-post lookup scope, drive profile-over-Settings through production opener, extract shared trackMenuExpanded if a 3rd opener tracks aria-expanded + onClose, keep aria-haspopup='dialog' aligned with Contextmenu role, decide whether orphaned threads re-parent in Guild.createChannelpac, watch Localuser.createChannel repeat-create redraw frequency, shared source-scan glob helper in src/webpage/test/, optional registerSignupCode e2e helper, optional shared Localuser test factory in pinsPanel.test.ts, optional 400 field-error parsing dedup in dataExport.ts.

From PR #541 (db04e987, r1 PASS 0M/6L):
- (1) Make variadic-swallow test in playwrightProjects.test.ts:23 able to fail (e.g. ['--project', 'chromium-phone', 'webkit*'] -> true).
- (2) Consider more descriptive blank ImageInput fallback label than I18n.settings.img() in settings.ts:1433.
- (3) Add comment explaining 'null as string | null' cast in dataExport.ts:88.
- (4) Note broader /explorer/i check in launchBranding.test.ts:427.
- (5) Scope fillPasswordChange query in mfaFormRetry.test.ts to the sub-form root rather than document.querySelector.
- (6) Optionally reuse stripScheme in user.ts:1609.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-28 (PR #542 1a0690bf, r1 BLOCK 1M/7L -> r2 PASS 0M/2L): (1) Users with gatewayCompression:true saved under the old default keep compression off (decide migrate vs document, devSettings.ts); (2) JSON framer rescans from start on incomplete chunks (quadratic on large split READY, localuser.ts:1514-1567); (3) consider extracting JSON framer to pure helper under utils/ with unit tests; (4) add tests for object split across decompressed chunks and skipping leading non-{ garbage; (5) optionally drop await on w.write(chunk.buffer).catch(failDecompress) to avoid coupling frame processing to handleEvent; (6) optionally console.warn on binary frames when compression is off (localuser.ts:1591); (7) draft blob URLs left in other channels or on account switch/logout are still unrevoked; (8) dev-server __BUILD_REVISION__ now stays at startup commit until restart (vite.config.js:101).

2026-12-28 (PR #543 9beeebd5, r1 PASS 0M/10L): (1) imgFallback.ts inplace recovery: check img is still in fallback state before restoring originalSrc (plus test); (2) imgFallback.ts: cap/back off online probes and drop after N failures; (3) settings.ts Form submitOnce: build values snapshot with currentVisibleValues(); (4) settings.ts Form: document/test dropping queued edits when a successful save closes the form; (5) stickerTagEmoji: accept non-bundled emoji / :name: and consider moving into Emoji; (6) getApiUrlsV1.appendApi: note or soften segment-only match for /xxx-api bases; (7) localuser.ts guildArrived: comment that awaitingResolve relies on resolveUrl running after READY; (8) localuser.ts resolveUrl: consider restoring URL route when pending joinedGuild misses its window; (9) findCommands: drop getCommands fallback and update test stubs; (10) share isSlashPopupOpen helper between channel.ts and localuser.ts; (11) consider splitting/renaming riderBugs.test.ts.

PR #544 (TASK-34/375) r1 lows: (1) settingOverlay.ts: bound awaitingLateCarry (TTL or one-shot) or clarify doc comment on same-origin iframes; (2) settingOverlay.ts: clear or comment on late-carry keys left at rest on ignored-event branches; (3) accountStore.test.ts: add test for expired late carry followed by session-only sign-in showing exactly one Dialog; (4) e2e/fixtures.ts: extract shared assertContextGuards helper (network, CSP, unmocked, contract + unchecked logging) for withBfcachePage, csp.spec.ts, two-tab-rekey.spec.ts; (5) document that withBfcachePage needs full Chromium build (not just headless shell); (6) notifyBannerPrompt.test.ts: use vi.waitFor for positive banner.hidden assertion after promptSettlesWith, and optionally point channelRefusals.test.ts settle=drain comment to setup.ts.

Closed by PR #545 (00c5a925). Fixed: settingOverlay.ts lateCarryArmedAt TTL bound (reusing isFreshStamp, passing now to isFreshHandoff) + sessionOnlyNavigation.test.ts and accountStore.test.ts tests; imgFallback.ts MAX_RECOVERY_PROBES=5 + isStillInFallbackState + brokenImageFallback.test.ts tests; gatewayJsonFramer.ts O(n) segment-array framer + test + localuser.ts wire-up + awaitingResolve comment; settings.ts currentVisibleValues() reuse + closed-form comment; e2e/fixtures.ts shared assertContextGuards across sharedLoginState, mockInstance, csp.spec.ts, full-storage-login.spec.ts + full Chromium binary note; polish in notifyBannerPrompt.test.ts, channelRefusals.test.ts, playwrightProjects.test.ts, dataExport.ts, mfaFormRetry.test.ts. Pre-PR fresh-context review: 0H/0M/5L (all fixed in a7232520). claude-review r1: PASS 0M/7L (all optional/comment/style nits). Disposition of remaining optional/speculative notes from TASK-395/365/367/376/PR #541-545: declined as deliberate design choices or optional refactors/style nits without user-visible defects; revisit only if those files are next edited.
<!-- SECTION:NOTES:END -->
