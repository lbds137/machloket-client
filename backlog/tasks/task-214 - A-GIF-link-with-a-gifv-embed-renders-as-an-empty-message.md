---
id: TASK-214
title: A GIF link with a gifv embed renders as an empty message
status: Done
assignee: []
created_date: '2026-12-05T17:06:00Z'
updated_date: '2026-12-06T13:03:00Z'
labels:
  - embeds
  - regression
dependencies: []
priority: high
ordinal: 145920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Source: cloud ultrareview 2026-12-05 (main 26903abe); code-read confirmed on main, not runtime-reproduced.

message.ts:49-53 embedReplacesText hides the link text when an image OR gifv embed's url equals the text (added in a710677d, 'a link keeps its text when a card is shown under it'). embed.ts generateHTML has no gifv case: it warns 'unsupported embed type' and returns an empty div. So a message that is just a Tenor/Giphy link (the GIF picker posts these; Spacebar's Tenor handler emits gifv) shows no text and no media, in the main body (message.ts ~1567) and in a forwarded snapshot (~1638). dateline.test.ts 'a link to an image or GIF shows the media alone' mocks generateHTML, so it misses this.

Fix: render gifv in Embed (looping video from video.url/proxy_url, image fallback), or hide the text only for types Embed actually renders. Red-first with the REAL Embed.generateHTML.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Premise corrected 2026-12-06: this server's Tenor/Giphy handling (genericImageHandler) emits type image, not gifv; gifv appears in the server source only as an enum value. Reachable anyway: postHandleMessage keeps a client/bot-supplied embed type (falsy -> rich only), so any API client could blank a message; Discord-imported data also carries gifv. Local dev DB A: 0 gifv embeds in 465 messages. Fix on branch fix/gifv-embed: Embed.replacesLinkText is the single predicate; gifv renders as a muted looping video honouring Play GIFs; a11y follow-up TASK-221.

Shipped in PR #264 (0cd9df3d). claude-review PASS with 6 lows: #1 relative image-embed URLs — no change needed: server code-read shows embed URLs are absolute (EmbedHandlers.ts:67-68 api proxy only when endpointPublic parses, :84 original new URL, :125 self-origin = url); unconfigured cdn endpoint yields 'null/...' (Attachment.ts:112) which never loaded before either; not runtime-confirmed (dev DB has no image embeds). #2 filed as its own task (video load failure). #3/#5 appended to TASK-221. #4/#6 carried lows.
<!-- SECTION:NOTES:END -->
