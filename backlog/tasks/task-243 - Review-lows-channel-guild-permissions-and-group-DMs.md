---
id: TASK-243
title: 'Review lows: channel, guild, permissions and group DMs'
status: To Do
assignee: []
created_date: '2026-12-17T21:20:10Z'
labels:
  - review-lows
dependencies: []
priority: low
ordinal: 174920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Leftovers from reviews of merged PRs, read against main on 2026-12-17 (carried-lows.md triage). Evidence in brackets. A PR touching the area takes any line; tick with the PR number or the decline reason.

- [ ] PR #279 pre-commit(1) channel: Channel.updateVoiceUsers runs Promise.all over User.resolve + Member.resolveMember fire-and-forget — wrap each lookup in try/catch so one failed resolve does not drop the whole voice list (channel.ts ~:1471 region; re-locate the site).
- [ ] PR #279(4) + PR #305(1) guildRefusals.test: replace the fixed 200 ms setTimeout race around searchMembers with vi.waitFor or a wider bound, and bound the await search in the leading-null test the same way (guildRefusals.test.ts:643, :669 — verified still present).
- [ ] PR #305(2) guildRefusals.test: optionally extract a makeSearchHarness() helper (drop the unused getUser: vi.fn()) and add a one-line all-null chunk pin ([null] -> []).
- [ ] PR #279(3) channel: in Channel.getOverwrites consider a placeholder row (raw id) when a user lookup fails so the overwrite stays visible/editable — noted on TASK-117 (To Do), which is the named rider.
- [ ] PR #317(1) localuser: decide on and test the forced @me reload in Localuser.updateChannel (site moved from :2202 — re-locate), or keep the old skip when guild.id === @me.
- [ ] PR #317(2) channel: gate parent clearing on json.parent_id !== undefined in Channel.updateChannel (channel.ts:4085 ternary still clears on omission) or document why; guildChannelMove.test.ts:57 relies on the current behavior.
- [ ] PR #317(3) webhooks: fall back to hook.url (not undefined) in normalizeWebhookUrl when a server-sent URL matches no regex and hook.token is absent (webhooks.ts:58-60 — verified).
- [ ] PR #317(4) tests: numeric and null nonce unit tests directly on Channel.messageCreate and Message.giveData (not confirmed: no channel.test.ts exists; check where messageCreate tests live).
- [ ] PR #317(5) commands: comment the Command.type ?? 1 (CHAT_INPUT) default (interactions/commands.ts:152 — verified no comment).
- [x] PR #281(1) direct: an unnamed group keeps its old defaultName in this.name/nameSpan after addRec/removeRec until a CHANNEL_UPDATE arrives (already shipped in `50bb36ea`, verified 2026-12-19).
- [x] PR #281(2) direct: optional test for addRec/removeRec with a detached row and no live badge (@me not open) — landed in PR #328 (`dbd7efcf`).
- [x] PR #281(3) direct: removeRec always allocates a new array via filter even when the user is absent — landed in PR #328 (`dbd7efcf`).
- [ ] TASK-209 localuser/commands: StringOption.displayChoices no-query branch feeds static choices in definition order onto MDSearchOptions, which prepends each row, so the bot LAST choice renders top and is what Enter/Tab commits (interactions/commands.ts:1189, the : this.choices branch — verified; same inversion the autocomplete round-trip fixed for its own rows).
- [ ] PR #279 pre-commit(2) tests: sibling unguarded 1n << BigInt(Permissions.permisions.indexOf(name as never)) test helpers, same TASK-118 pattern — channelPermissions.test.ts:12, composerLock.test.ts:23, channelDragContainer.test.ts:91 (all three verified).
- [ ] PR #325(1) channel/localuser tests: drop the test-harness runtime guards in Localuser.clearChannelFocus/Channel.collectBox (typeof prev.collectBox === function at localuser.ts:783, prev.infinite?.delete?.()?.catch?. at :788, typeof this.localuser?.fileExtange === function at channel.ts:2366 — all three verified) and fill in unit stubs (e.g. fileExtange: () => [[], new WeakMap()]) so missing runtime fields fail loudly instead of silently.
<!-- SECTION:DESCRIPTION:END -->
