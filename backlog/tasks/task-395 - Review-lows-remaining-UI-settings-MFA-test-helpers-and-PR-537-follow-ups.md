---
id: TASK-395
title: 'Review lows: remaining UI, settings, MFA test helpers, and PR #537 follow-ups'
status: Done
assignee: []
created_date: '2026-12-28T04:38:03Z'
updated_date: '2026-12-28T07:37:58Z'
labels:
  - review-lows
  - ui
dependencies: []
priority: low
type: chore
ordinal: 319960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Split from closed TASK-370 (PR #537 shipped user-visible & core items) plus PR #537 r1 PASS (0M/6L) lows:

From TASK-370 (remaining actionable):
- Deduplicate capturePrompts/stubUserSettings/makeSettingsUser across mfaFormRetry.test.ts and changeUsernameForm.test.ts; add HTTP method to RecordedRequest in test/setup.ts; use a stable handle in fillPasswordChange; optional mfa_enabled=false label-span cleanup.
- Drop redundant inline zIndex='200' in Dialog.show (after updating checkURLs.test.ts), migrate backupCodes/login/register to .aboveOverlay or document exclusions, and decide/comment #loading + #recoveryBanner in VERIFY_EMAIL_COVERED.
- Share change-email form builder between verifyEmailScreen.ts and localuser.ts; propagate or comment stale localuser.user.verified after 400 -> /users/@me re-check; tighten verifyEmailScreen.test.ts gottenReady test, add untimed upload 403 test, and add e2e mock spec for REQUIRE_VERIFIED_EMAIL.
- Optional openInNewTab(a) helper in utils/, confirmDialog helper for backupCodes/authorizedApps, and vi.waitFor in file.test.ts refreshed-URL test.
- Optional normalizeVerificationLevel move out of utils/refusalText.ts, share 50009 short-circuit in commands.ts, note/decide stored level 4 save behavior, and add unit tests for thread-from-message, forum post create, poll vote/expire, and context-command 50009 paths.
- e2e/session-401.spec.ts: release memberHeld in try/finally and verify phone/width clip assertions; e2e coverage for channel.focus 404 when target deleted without MESSAGE_DELETE; optional re-read MFA factor at submit time; optional move of 429 message-edit/thread-rename tests out of automodAlerts.test.ts.
- Optional RoleList non-channel test/comment, returnFromSub cleanup, hasCachedMiss mention-budget exemption, and .friendTab --tab-pad-x scoping.

From PR #537 (844391ca, r1 PASS 0M/6L):
- (1) Give ImageInput's button container a fallback accessible name (e.g. I18n.settings.img()) or img alt when label is empty (settings.ts:1433).
- (2) Add a keyboard-activation assertion (Enter/Space triggering hidden file input click) for ImageInput in formInputNames.test.ts.
- (3) Rename onFocus -> onActivate in wireSearchResultActivation (utils/searchView.ts:37).
- (4) Rename AutoMod test at automod.test.ts:711 ('clears stale bannerError on close' -> 'does not leave a list banner after closing').
- (5) Rename *Deleted* AutoMod alert-channel translation keys (actionAlertChannelDeleted / actionAlertChannelDeletedError / summaryActionAlertDeleted) or flag the copy change for translators.
- (6) Comment why searchView.test.ts afterEach viewport reset is conditional (or make it unconditional).
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-28 (PR #538 TASK-394 r1 PASS 0M/7L, eb96bcf3): (1) replace Form-internal .suberror removal in localuser.ts export submit handler with a Form.clearError(name) helper or .suberrora selector to avoid the 100ms makeError race; (2) comment that the GET fallback skips password verification and optionally narrow 404 fallback when body carries a Spacebar code; (3) note 400 field-error parsing duplicates Form's fetchURL path (optional); (4) add a mid-flight abort test checking {ok:false, cancelled:true} in dataExportFlow.test.ts (or rename existing test); (5) simplify export success path to dialog.hide() letting onhide run cleanup once; (6) widen mfaRefused declaration (null as string | null) so TS does not narrow it to null.

2026-12-28 (split from closed TASK-365/TASK-367 + PR #539 7305ec0b r1 PASS 0M/6L): From TASK-365: PR #517 (4) make Channel.contextmenu.findRebuilt byClass fallback independent of state classes / scope forum-post lookup, (6) drive profile-over-Settings through production opener; PR #531 (1) extract shared trackMenuExpanded if a 3rd opener tracks aria-expanded + onClose, (5) keep aria-haspopup='dialog' aligned with Contextmenu role. From TASK-367: PR #508 decide whether orphaned threads (parent arrives later) should be re-parented in Guild.createChannelpac; watch Localuser.createChannel repeat-create redraw frequency. From PR #539 r1: (1) share stripScheme between utils/accountRow.ts and oauth2/auth.ts and comment why .oauthAccountOption stays separate; (3) make voiceControlsKeys.test.ts focus-outline assertion independent of tab order; (4) drop redundant bare await import('./localuser') in pinsPanel.test.ts; (5) consider shared Localuser test factory in pinsPanel.test.ts; (6) assert Escape focus target in contextmenu.test.ts detached-HTMLicon case. Also note CI WebKit flake on PR #539: e2e/automod.spec.ts:49 timed out at 30s mid-pressSequentially on e2e (webkit, 1), passed on rerun.

2026-12-28 (split from closed TASK-376 + PR #540 9286ab3c r1 PASS 0M/6L): From TASK-376 optional notes: shared source-scan glob helper in src/webpage/test/ (navigationGuard/rawFetch/hardcodedText/ownLinks/testOnlyExportsGuard); optional registerSignupCode e2e helper. From PR #540 r1: (1) requestedWebKitProject in utils/playwrightProjects.ts: drop ? glob and webkit* prefix shorthand (or comment why kept) to match Playwright CLI; (2) add test/comment that variadic --project swallows positional spec path; (3) tighten setext/fence detection in docsConsistency.test.ts (skip list/blockquote/table/ordered-list prevLine, cap fence indent at 3 spaces); (4) decide whether /spacebar explorer/i in launchBranding.test.ts should tighten back to /explorer/i; (5) optionally point favorites.ts/service.ts unsafe-key sets at utils/safeKey.ts and import safeKey.js directly in utils.ts (drop accountsRebase re-export); (6) add 'no app imports' note to utils/playwrightProjects.ts. Also 2nd sighting of GH CI WebKit flake: e2e/automod.spec.ts:49 timed out at 30s on line 150 click after Escape on e2e (webkit, 1) run 52237291810, passed on rerun.

2026-12-28 (PR #541 db04e987, r1 PASS 0M/6L, first cloud run green): Resolved PR #537/#538/#539/#540 lows + AutoMod WebKit e2e split (e2e/automod.spec.ts split into CRUD test and 400 code 200000 refusal test) + RecordedRequest.method + fillPasswordChange aria-label + file.test.ts vi.waitFor + session-401.spec.ts try/finally. Dialog.show already had no inline zIndex='200'; *Deleted* AutoMod keys kept intentionally for translatewiki stability; Dialog.hide() does not invoke onhide so cleanup() kept on success path (commented). Remaining optional/unbuilt items and PR #541 lows moved to TASK-399.
<!-- SECTION:NOTES:END -->
