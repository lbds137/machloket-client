---
id: TASK-36
title: Webhook author missing-avatar normalize
status: Done
assignee: []
created_date: '2026-11-19T22:20:00Z'
updated_date: '2026-12-07T00:11:00Z'
labels:
  - deferred
dependencies: []
priority: low
ordinal: 570
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
A webhook author payload with NO avatar field keys the cache like null (user.ts webhook uid uses avatar ?? null), and a fresh User keeps avatar undefined, so getpfpsrc builds /avatars/<id>/undefined.png. Reachable path: a MESSAGE_UPDATE carrying a partial author (localuser.ts ~1115 -> giveData -> new User). Normalize undefined->null at the User boundary (red test first); fix the cache-side undefined write together. Check what the server actually sends for a webhook message author on MESSAGE_UPDATE first.
<!-- SECTION:DESCRIPTION:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Landed in PR #276 (7f5af3aa): initialized User.avatar = null (plus username/discriminator defaults), normalized missing webhook avatar to null in User.cacheKey, rejected undefined/non-string avatar updates in userupdate, and guarded getpfpsrc()/getBannerUrl() so missing avatars fall back to defaultAvatarSrc() instead of /avatars/<id>/undefined.png, with regression pins in userWebhookAvatar.test.ts.
<!-- SECTION:FINAL_SUMMARY:END -->
