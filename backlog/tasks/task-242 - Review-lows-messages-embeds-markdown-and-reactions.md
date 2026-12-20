---
id: TASK-242
title: 'Review lows: messages, embeds, markdown and reactions'
status: Done
assignee: []
created_date: '2026-12-17T21:19:54Z'
updated_date: '2026-12-20T12:02:00Z'
labels:
  - review-lows
dependencies: []
priority: low
ordinal: 173920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Leftovers from reviews of merged PRs, read against main on 2026-12-17 (carried-lows.md triage). Evidence in brackets. A PR touching the area takes any line; tick with the PR number or the decline reason. Lines marked not confirmed need re-reading first.

- [x] PR #314(2) embed: nested safeLink links inside an embed title fire both the inner and outer handlers because activate/jump does not call stopPropagation (PR #342 `50390421`: live click/auxclick/Enter in `MarkDown.safeLink` now stop propagation; pinned in `linkSafety.test.ts`).
- [x] PR #314(3) markdown: add stopPropagation() on onkeydown Enter activation of untrusted links (PR #342 `50390421`: `activate` calls `stopPropagation()` on `KeyboardEvent` Enter — including inside unrevealed spoilers — pinned in `linkSafety.test.ts`).
- [x] PR #314 notes: unrevealed spoilers containing untrusted links create a tab stop until spoilers gain keyboard reveal; setPreferences/migration drop unknown preference keys unlike updatePreferences (PR #342 `50390421`: carried as inline notes in `markdown.ts` and `userPreferences.ts`).
- [x] PR #326(1) message: filter unresolved custom emoji ids out of bindButtonEvent quick-react recents (PR #342 `50390421`: skips nameless custom emoji matching `emoji.ts` before taking up to 3 buttons, capped at 24 candidates; pinned in `fetchRefusals.test.ts`).
- [x] PR #326(2) message.test: restore the original-order C6 me-preservation case alongside the reversed-order one in the TASK-68 C6 describe (PR #342 `50390421`: restored in `message.test.ts`).
- [x] PR #280(2) message: appendEmbeds duplicate-link check now handles masked links via replacesLinkText; exact-URL match unchanged — decide whether server-normalized URL variants matter (PR #342 `50390421`: kept exact-URL match and documented why in `message.ts` — server-normalized/redirected URLs render a harmless fallback link on media failure without fuzzy-match false positives).
- [x] PR #280(3) components: hasParseableMediaUrl narrowed to the real shape; optional http(s)-only restriction (PR #342 `50390421`: restricted `hasParseableMediaUrl` in `compontents.ts` to `http:` / `https:`; pinned in `componentFailure.test.ts`).
- [x] PR #280(5) components: drop the redundant second validRgbColor check in Container.getHTML (PR #342 `50390421`: replaced with `this.accentColor !== undefined`; pinned `0`, `-1`, `0x1000000` in `componentFailure.test.ts`).
- [x] PR #315(2) embed: check whether module-lifetime sharedGifObserver retains removed offscreen videos; unobserve from message/embed teardown if so (PR #342 `50390421`: added `teardownGifVideos(root)` in `embed.ts` and wired it into `Message.deleteDiv()`, `Message.deleteEvent()`, and `Message.generateMessage()` rebuilds, plus cancelling pending `gifPlaybackMode()` wiring and late `error` events; pinned in `embedGifv.test.ts`).
- [x] PR #315(3) embed/file: add Enter/Space keyboard activation or role=button on focusable message images whose onclick opens ImagesDisplay (PR #342 `50390421`: added `role="button"`, accessible `aria-label`s stripping `SPOILER_`, `Enter`/`Space` activation on `fillImage` and non-fullscreen `File.getHTML`, plus `img.inert` + `openLightbox()` blur-spoiler gating; pinned in `embedGifv.test.ts` and `file.test.ts`).
- [x] PR #315(4) embed: re-check or document syncFocusability running its parentElement.closest check before attach (PR #342 `50390421`: documented post-microtask synchronous-attach assumption at `syncFocusability` in `utils/utils.ts`).
- [x] PR #315(5) utils: setImgSrc skips assignment when img.src === safe — confirm same-URL retry callers are unaffected (PR #342 `50390421`: audited all `setSrcs` callers across `src/webpage/` — none retry a failed load at the same URL; documented invariant at `setImgSrc` in `utils/utils.ts`).
- [x] PR #315(1) embed: treat detached-at-observe IO entries (!video.isConnected && !wasConnected) as inView = entry.isIntersecting (false) and call sync() (PR #342 `50390421`: synced detached-at-observe entries without unobserving and initialized `wasConnected = video.isConnected` in `embed.ts`; pinned in `embedGifv.test.ts`).
<!-- SECTION:DESCRIPTION:END -->
