---
id: TASK-348
title: >-
  A rail-keys e2e test failed once: Escape in Add a server didn't give the focus
  back
status: Done
assignee: []
created_date: '2026-12-24T13:32:26Z'
updated_date: '2026-12-25T18:17:58Z'
labels: []
dependencies: []
priority: low
type: bug
ordinal: 272960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Seen once, 2026-12-24, in a cloud suite run on 588e2c6c (e2e/rail-keys.spec.ts:109, the last assertion, line 141). The Add a server button was on the page but did not have the focus within 5 s of Escape. The run before it passed the same test on the same app code. Not reproduced: 20 plain runs and 40 with the processor slowed 4 to 14 times all passed. Ruled out by a focus log: a channel that loads slowly taking the focus late, as the message box takes it at once. Not known: whether the dialog closed at all, and what had the focus. If it comes back, get the failure's error-context.md from the run first (the cloud run does not keep it).
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Seen a second time, 2026-12-24, in a cloud run on 3f81c430 (forum changes only), at another line: 136. Enter on Discovery did nothing in 5 s and the page stayed on the channel of Other Place. The same commit passed the whole tier on the rerun (414 of 414). A guess, not reproduced: the test waits for the message box to take the focus after it opens Mock Guild, but not after Other Place, so the box may take it between the check of Discovery and the Enter. If so, the fix is the same wait after Other Place; hold back the answers of its channel to show it first.

Fixed the second failure (line 136) in PR #461 (8243c814): reproduced red-first with mockInstance.holdMembers = true releasing Other Place's member lookup after Discovery got focus, and added await expect(page.locator("#typebox")).toBeFocused() after Space on Other Place. Also added focus assertions on Add a server after Shift+Tab and on role=dialog before Escape. Keeping TASK-348 open as a watch for the unconfirmed first failure (line 141, Escape in Add a server not returning focus).

Seen a third time, 2026-12-25, in cloud run task106-0f3d8aefd0-20261225T055252Z (Options container classes only; 413/414 e2e passed) at line 141 ([chromium-phone] rail-keys.spec.ts:109): after Enter on Discovery + toHaveURL(/channels/@me/discover) + Shift+Tab, rail(page, 'Add a server') stayed inactive for 5s.

Seen a fourth time, 2026-12-25, in cloud run task350-avatar-r2-a3f9e54063-20261225T112633Z (avatar lows only, running concurrently with task230-vite; 414/415 e2e passed) at line 139 ([chromium-phone] e2e/rail-keys.spec.ts:109): after Enter on focused Discovery, page URL stayed on Other Place's channel (1200000000000000106/1200000000000000206) instead of /channels/@me/discover for 5s.

Seen a fifth time, 2026-12-25, in cloud run task358-r2-5fc8d4b70a-20261225T141538Z (NSFW/composer changes only; 417/418 e2e passed) at line 139 ([chromium-phone] e2e/rail-keys.spec.ts:109): after Enter on focused Discovery, page URL did not reach /channels/@me/discover within 5s. Rerun task358-r3 on the exact same commit (5fc8d4b7) passed 418/418.

Root cause fixed in PR #497 (ebe4a34a, with TASK-359): Other Place's in-flight Channel.focus() grabAfter fetch resolved after Enter on Discovery and called getHTML(true) because clearChannelFocus() had not bumped Channel.genid and Channel.focus() always reopened when channelfocus !== this. Reproduced red-first and pinned with a deterministic e2e regression test in e2e/rail-keys.spec.ts.
<!-- SECTION:NOTES:END -->
