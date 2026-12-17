---
id: TASK-242
title: 'Review lows: messages, embeds, markdown and reactions'
status: To Do
assignee: []
created_date: '2026-12-17T21:19:54Z'
labels:
  - review-lows
dependencies: []
priority: low
ordinal: 173920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Leftovers from reviews of merged PRs, read against main on 2026-12-17 (carried-lows.md triage). Evidence in brackets. A PR touching the area takes any line; tick with the PR number or the decline reason. Lines marked not confirmed need re-reading first.

- [ ] PR #314(2) embed: nested safeLink links inside an embed title fire both the inner and outer handlers because activate/jump does not call stopPropagation (title site now embed.ts:365; markdown.ts:1603 has the same shape on Enter).
- [ ] PR #314(3) markdown: add stopPropagation() on onkeydown Enter activation of untrusted links (markdown.ts:1603 — verified still missing).
- [ ] PR #314 notes: unrevealed spoilers containing untrusted links create a tab stop until spoilers gain keyboard reveal; setPreferences/migration drop unknown preference keys unlike updatePreferences — carry both as notes when either area is touched.
- [ ] PR #326(1) message: filter unresolved custom emoji ids out of bindButtonEvent quick-react recents (matching emoji.ts:618) so deleted/left-guild emoji do not render dead buttons (not confirmed: the recents block moved — locate it in message.ts first).
- [ ] PR #326(2) message.test: restore the original-order C6 me-preservation case alongside the reversed-order one in the TASK-68 C6 describe (not confirmed: check whether an original-order case already exists in the describe body).
- [ ] PR #280(2) message: appendEmbeds duplicate-link check now handles masked links via replacesLinkText; exact-URL match unchanged — decide whether server-normalized URL variants matter (message.ts:75-82).
- [ ] PR #280(3) components: hasParseableMediaUrl narrowed to the real shape (compontents.ts:90); the optional http(s)-only restriction was not taken (URL.canParse accepts any scheme).
- [ ] PR #280(5) components: drop the redundant second validRgbColor check in Container.getHTML (constructor already guards at compontents.ts:336; getHTML re-checks at :345).
- [ ] PR #315(2) embed: check whether module-lifetime sharedGifObserver retains removed offscreen videos in Chromium heap snapshots; unobserve from message/embed teardown if so (embed.ts:62-76).
- [ ] PR #315(3) embed/file: add Enter/Space keyboard activation or role=button on focusable message images whose onclick opens ImagesDisplay (fillImage path).
- [ ] PR #315(4) embed: re-check or document syncFocusability running its parentElement.closest check before attach.
- [ ] PR #315(5) utils: setImgSrc skips assignment when img.src === safe (utils/utils.ts:4137; moved from embed.ts since the review) — confirm same-URL retry callers are unaffected.
- [ ] PR #315(1) embed: treat detached-at-observe IO entries (!video.isConnected && !wasConnected) as inView = entry.isIntersecting (false) and call sync(), so videos attached offscreen during history prepend do not autoplay until scrolled in and out (current code early-returns without syncing — embed.ts:112-117, verified; the teardown branch pauses only when wasConnected).
<!-- SECTION:DESCRIPTION:END -->
