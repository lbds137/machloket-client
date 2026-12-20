---
id: TASK-243
title: 'Review lows: channel, guild, permissions and group DMs'
status: Done
assignee: []
created_date: '2026-12-17T21:20:10Z'
updated_date: '2026-12-20T10:52:00Z'
labels:
  - review-lows
dependencies: []
priority: low
ordinal: 174920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Leftovers from reviews of merged PRs, read against main on 2026-12-17 (carried-lows.md triage). Evidence in brackets. A PR touching the area takes any line; tick with the PR number or the decline reason.

- [x] PR #279 pre-commit(1) channel: Channel.updateVoiceUsers runs Promise.all over User.resolve + Member.resolveMember fire-and-forget — wrap each lookup in try/catch so one failed resolve does not drop the whole voice list — landed in PR #341 (`7f13a76a`).
- [x] PR #279(4) + PR #305(1) guildRefusals.test: replace the fixed 200 ms setTimeout race around searchMembers with vi.waitFor or a wider bound, and bound the await search in the leading-null test the same way — landed in PR #341 (`7f13a76a`).
- [x] PR #305(2) guildRefusals.test: optionally extract a makeSearchHarness() helper (drop the unused getUser: vi.fn()) and add a one-line all-null chunk pin ([null] -> []) — landed in PR #341 (`7f13a76a`).
- [x] PR #279(3) channel: in Channel.getOverwrites consider a placeholder row (raw id) when a user lookup fails so the overwrite stays visible/editable — deferred to its named rider TASK-117 (already tracked on TASK-117's description).
- [x] PR #317(1) localuser: decide on and test the forced @me reload in Localuser.updateChannel, or keep the old skip when guild.id === @me — kept the `@me` skip with test and comment in PR #341 (`7f13a76a`).
- [x] PR #317(2) channel: gate parent clearing on json.parent_id !== undefined in Channel.updateChannel or document why — documented why omission clears parent in PR #341 (`7f13a76a`).
- [x] PR #317(3) webhooks: fall back to hook.url (not undefined) in normalizeWebhookUrl when a server-sent URL matches no regex and hook.token is absent — landed in PR #341 (`7f13a76a`).
- [x] PR #317(4) tests: numeric and null nonce unit tests directly on Channel.messageCreate and Message.giveData — landed in PR #341 (`7f13a76a`).
- [x] PR #317(5) commands: comment the Command.type ?? 1 (CHAT_INPUT) default — landed in PR #341 (`7f13a76a`).
- [x] PR #281(1) direct: an unnamed group keeps its old defaultName in this.name/nameSpan after addRec/removeRec until a CHANNEL_UPDATE arrives (already shipped in `50bb36ea`, verified 2026-12-19).
- [x] PR #281(2) direct: optional test for addRec/removeRec with a detached row and no live badge (@me not open) — landed in PR #328 (`dbd7efcf`).
- [x] PR #281(3) direct: removeRec always allocates a new array via filter even when the user is absent — landed in PR #328 (`dbd7efcf`).
- [x] TASK-209 localuser/commands: StringOption.displayChoices no-query branch feeds static choices in definition order onto MDSearchOptions — fixed both empty-query and >8 filtered branches in PR #341 (`7f13a76a`).
- [x] PR #279 pre-commit(2) tests: sibling unguarded 1n << BigInt(Permissions.permisions.indexOf(name as never)) test helpers — guarded all three in PR #341 (`7f13a76a`).
- [x] PR #325(1) channel/localuser tests: drop the test-harness runtime guards in Localuser.clearChannelFocus/Channel.collectBox and fill in unit stubs — landed in PR #341 (`7f13a76a`).
<!-- SECTION:DESCRIPTION:END -->
