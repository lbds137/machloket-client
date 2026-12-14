---
id: TASK-68
title: Drain rider pack (C/P families)
status: Done
assignee: []
created_date: '2026-11-19T22:21:00Z'
updated_date: '2026-12-14T08:34:00Z'
labels:
  - deferred
dependencies: []
priority: medium
ordinal: 910
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
- C7: acceptInvite matches "already a member" by an English regex (acceptInvite.ts:27) — a translated/stock message means refusal instead of opening the guild; stable server code + regex fallback (server ask rides the same relay).
- C6-client + openapi shapes: instance config typed as Object, member counts {} — server artifacts, relayed; client tolerates both shapes.
- C10: request bodies rely on ajv coerceTypes (inviteLink.ts:20 max_age string; message.ts:1900-1903 poll answer_ids numbers) — send schema types.
- R10: embed color:null (embed.ts:108-111) + missing component arrays (compontents.ts:129/250-251/276) throw -> whole message dropped; per-embed/component try/catch + typeof color === "number".
- R11: embed.ts:355 src "undefined" without a thumbnail proxy_url; compontents.ts:408 impossible range check; links activate on mouseup (drag-select opens the dialog); markdown.ts:1017 bracket rule.
- P10: userPreferences fields unvalidated (a non-array notification sound throws localuser.ts:3453) — per-field coercion.
- P11: the instance ping is cached forever in userinfos.instances (localuser.ts:7134) — fetchedAt + TTL.
Trigger: next touch of each file.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Ultrareview 2026-12-05 (main 26903abe), code-read confirmed: R11 re-found (embed.ts ~357 generateLink img.src = thumbnail.proxy_url, no url fallback, no refreshIfNeeded); fix as generateRich: refreshIfNeeded(proxy_url || url).

PR #280 (3df1b14c, 2026-12-06): landed R10 (embed color 0..0xffffff validation, missing component arrays/media/accent_color/option guards, per-embed/component try/catch isolation, poll-result fields guard) and embed/component R11 (generateLink/generateArticle httpSrc + refreshIfNeeded fallback, ErrorElm integer 1..20 range check). Remaining: C7, C6-client, C10, R11 markdown mouseup drag-select (markdown.ts bracket rule already uses indexOf), P10, P11.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Completed all remaining actionable riders in PR #314 (merge d43eb18d): C10 (numeric invite max_age, string[] poll answer_ids), C6-client (Message.giveData reactions normalization honoring explicit me, user_ids fallback, and MESSAGE_UPDATE prior me preservation; instance config {} / member counts tolerance verified already covered in instancePing.test.ts and settingsGetRefusals.test.ts), R11 remaining (masked markdown link localuser + onclick/onauxclick/keyboard/spoiler/drag-select activation), P10 (UserPreferences per-field validation/coercion, non-object JSON guard, unknown-key and valid-sibling preservation), and P11 (24h instance ping TTL + fetchedAt + synchronous cached ping/loading title + stale fallback). R10 and earlier R11 embed/component pieces landed previously in PR #280. C7 (acceptInvite already-a-member stable error code) verified still blocked on machloket-server (Member.ts throws code-less 400) and split into TASK-239.
<!-- SECTION:FINAL_SUMMARY:END -->
