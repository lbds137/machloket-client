---
id: TASK-370
title: >-
  Review lows: initials, RoleList/settings, markdown cache and pfp comments (PRs
  #478, #481, #487, #496)
status: Done
assignee: []
created_date: '2026-12-26T20:56:13Z'
updated_date: '2026-12-28T04:38:29Z'
labels:
  - review-lows
  - ui
dependencies: []
priority: low
type: chore
ordinal: 294960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Split from TASK-350 (verified open on main; PR #481 role.ts vsmaller and PR #487 markdown.ts cap comment already shipped):

- (Optional) Decide whether a guild whose initials come out empty (e.g. a guild named 's) should fall back to the raw name's first grapheme instead of rendering a blank icon (src/webpage/utils/initials.ts).
- (Optional) Add a channel = false RoleList test or comment noting vsmaller on the non-channel path (PR #481).
- (Optional) Consider returnFromSub() cleanup in src/webpage/settings.ts if needed later (PR #481).
- (Optional) Optionally exempt negative-cache hits from mention budget via a public Localuser.hasCachedMiss(id) (PR #487).
- (Optional) Split the failedSrcs comment sentence in src/webpage/user.ts:949-951 for readability (PR #496).
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-26 (PR #500, TASK-363 round-2 review lows):
- Drop the redundant requestStoragePersistence() call from Directory.createHome() in src/webpage/utils/utils.ts (boot-time module call already invokes it).
- Optionally add a unit test exercising MarkDown.boxupdate with computedLength on an unfocused box when window.getSelection().rangeCount === 0 (src/webpage/markdown.ts).

2026-12-26 (PR #501, TASK-323 round-1 review lows):
- Log instead of silently swallowing Member.new rejections in src/webpage/message.ts:giveData (e.g. console.error('[Message] failed to hydrate member', err)).
- Update the message member hydration regression test in src/webpage/memberLookup.test.ts to use vi.waitFor instead of two Promise.resolve() ticks and spy on console.error once the catch logs instead of the ineffective unhandledrejection check.
- Type guildjson.presences as presencejson[] instead of unknown[] in src/webpage/jsontypes.ts.

2026-12-27 (PR #504, 1a07b032): Completed src/webpage/user.ts:949-951 failedSrcs comment split (PR #496 low). Added PR #504 round-1 review lows: (1) extend e2e/member-menu.spec.ts rendered-menu slice to start at start - 1 and assert the leading '---' divider before Add roles; (2) optionally factor the duplicated MANAGE_ROLES visible predicate in src/webpage/user.ts User.setUpContextMenu into a shared helper.

PR #509 (TASK-377, MFA form retry on password/email/app-edit) review lows (all low):
- (low) Optional: re-read factor (TOTP vs WebAuthn) at submit time rather than when the sub-form is built (applies across all mfaRetry call sites).
- (low) Move duplicated capturePrompts and stubUserSettings into a shared src/webpage/test/ helper and add HTTP method to RecordedRequest in test/setup.ts so mfaFormRetry.test.ts can drop spyFetchMeta/captureWithMeta.
- (low) Find new-password inputs in fillPasswordChange (mfaFormRetry.test.ts) by a stable handle instead of options.slice(-2).
- (low) Run opt-in real-server tier (npm run test:e2e:real) once with a TOTP account on change-password and change-email.

PR #511 (TASK-379, remove inline 2FA code input on change-username) round-1 review lows (all low):
- (low) Optional: pass mfaRetry on change-username and change-discriminator forms too when server enforces MFA there.
- (low) Deduplicate makeSettingsUser/stubUserSettings helpers between changeUsernameForm.test.ts and mfaFormRetry.test.ts.
- (low) Optional cleanup on mfa_enabled=false label-span assertion in changeUsernameForm.test.ts.

PR #512 (TASK-381, r2 0M/3L): (1) dead old home keys (featuresTitle/featuresDesc1/featuresTitle3/featuresDesc3/featuresTitle4/featuresDesc4/heroSubtitle) remain in cs/es/fr/nl.json (left untouched per en.json-only rule; drop on locale sync); (2) orphaned src/webpage/public/features/spacebar-explorer-int.webp still ships (needs owner yes before rm); (3) hosted-build e2e coverage for hidden #instanceSection.

PR #513 (TASK-380, r3 0M/5L): (1) narrow bare 40002 match in isEmailVerificationRefusal (utils/apiFetch.ts) or re-check GET /users/@me on 400 resend so an already-verified account can exit; (2) make content outside #page inert while verifyEmailScreen is open and replace inline zIndex='200' with a shared stacking token; (3) share change-email form builder between verifyEmailScreen.ts and localuser.ts and settle rotated-token adoption; (4) tighten verifyEmailScreen.test.ts gottenReady test (avoid broad .catch), add untimed upload 403 test, and add e2e/mock spec for REQUIRE_VERIFIED_EMAIL; (5) route #page inert toggling through utils/covers.ts setCovered.

PR #514 (TASK-301, r1 0M/5L): (1) fold #sentdms .groupDmDiv:hover/:focus-visible into the shared rail-icon selector at style.css:3625; (2) consider scoping #sideContainDiv overflow: clip to closed state or adding overflow-clip-margin so #player/focus rings in open desktop panels aren't clipped; (3) consider keeping only --tab-pad-x on .friendTab or scoping padding-inline to .friendTabRow .friendTab; (4) verify phone/width assertions fail without #page/#sideContainDiv clips or add a mid-slide #mainarea phone pass in e2e/session-401.spec.ts; (5) optionally release memberHeld in a try/finally in e2e/session-401.spec.ts.

PR #515 (TASK-126, r1 PASS 0M/4L, merged 01c2c46a — folded PR #504 user.ts MANAGE_ROLES helper + TASK-343 file.ts spoiler filename/comment lows): (1) optional small openInNewTab(a) helper in utils/ to unify target=_blank + rel=noopener noreferrer across ~6 sites (sourceOffer.ts:47, localuser.ts:6440); (2) add rel=noopener noreferrer to target=_blank anchors in markdown.ts (857, 1033, 1741); (3) use vi.waitFor instead of await Promise.resolve() in file.test.ts refreshed-URL attachment test; (4) cosmetic: shorten File.spoiler docstring.

2026-12-27 (PR #517, 7b5a1069): Shipped PR #513 user-visible lows (1) 400 resend GET /users/@me verified re-check, (2) inert siblings outside #verifyEmailScreen + --z-verify-email/--z-overlay-dialog CSS tokens & .aboveOverlay, and (5) routing #page inert via setCovered. Added PR #517 r1 PASS (0M/6L) lows for this area: (1) drop redundant inline zIndex='200' in Dialog.show (after updating checkURLs.test.ts) and migrate backupCodes.ts/login.ts/register.ts to .aboveOverlay or document exclusions; (2) decide whether #loading (z 110) should be excluded from VERIFY_EMAIL_COVERED and comment that #recoveryBanner inertness is intentional; (3) propagate or comment on stale localuser.user.verified after 400 -> /users/@me re-check.

2026-12-27 (PR #522, 2fa21ae3): Shipped backup-code regen confirmation dialog, mfaRetry on Change Username/Discriminator + rotated-token adoption on Change Email, live deleted-reply chip refresh (markReplyDeleted), rel=noopener noreferrer in markdown.ts, guildInitials fallback, and desktop open #sideContainDiv overflow: visible. Added PR #522 r1 PASS (0M/8L) lows: (1) share rotatedTokenOf helper across localuser.ts Change Email/Password and verifyEmailScreen.ts; (2) drop unused data-reply-target attribute in message.ts:1720 or use it in deleteEvent; (3) optional bulk-delete reverse index/single scan in message.ts:1414; (4) keep e2e coverage for channel.focus 404 when target was deleted without MESSAGE_DELETE; (6) check desktop #sideContainDiv overflow: visible slide-in spill in WebKit; (7) optional shared confirmDialog helper for backupCodes.ts and oauth2/authorizedApps.ts.

2026-12-27 (PR #524, TASK-386 r1 PASS 0M/6L): (1) consider moving normalizeVerificationLevel out of utils/refusalText.ts into a neutral module; (2) optionally share the 50009 short-circuit in commands.ts with refusalText; (3) note generic Form errors (settings.ts:3552) show generic 50009 copy when no verificationLevel context is passed; (4) decide whether a stored level 4 should count as changed when saving High to migrate it to 3; (5) add unit tests for thread-from-message onErrorBody, forum post create, poll vote/expire, and context-command 50009 paths (item 6 server role-exemption/voice-gate claims already confirmed against server PR #683 contract).

2026-12-27 (PR #526 TASK-387 r2 PASS 0M/8L): (1) disable Save or Edit while a rule's toggle PATCH is in flight so Save cannot overtake an in-flight toggle; (2) show toggle failure in open editor or clear stale bannerError on editor close; (3) client-side rule name length limit if server adds one; (4) client-side exempt role/channel count caps if server adds them; (5) confirm/comment UTF-16 vs code-point counting for custom_message; (6) soften deleted-alert-channel copy/summary for non-deletion channel_id errors or non-alertable channels; (7) use isolate(rule.name) in toggle aria-label; (8) run MACHLOKET_SERVER_CONTRACT check for GET auto-moderation/rules mock.

2026-12-27 (PR #528 TASK-390 r3 PASS 0M/3L, merged e63213b3): (1) optionally move the 429 message-edit / thread-rename tests out of automodAlerts.test.ts next to existing edit/channel-settings tests; (2) start the AutoMod notice author button and aria-label from this.member?.name ?? this.author.name on first paint (matching reply chip and notification); (3) make the e2e #channelw overflow check fail loudly if #channelw is missing instead of returning 0.

2026-12-27 (PR #535 TASK-393 r1 PASS 0M/6L, a193c76d): (3) consider aria-labelledby or <label> instead of copying label text into aria-label on TextInput/DateInput; (4) deduplicate generateHTML between TextInput and DateInput; (5) check/name remaining settings.ts inputs (MDInput, ColorInput, FileInput, EmojiInput).

2026-12-27: Closed after PR #537 (844391ca, r1 PASS 0M/6L) shipped user-visible AutoMod, settings input names, message hydration, token rotation, and CSS items; remaining actionable items + PR #537 lows moved to TASK-395, external waits moved to Deferred TASK-396.
<!-- SECTION:NOTES:END -->
