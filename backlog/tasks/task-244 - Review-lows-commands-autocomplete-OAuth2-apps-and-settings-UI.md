---
id: TASK-244
title: 'Review lows: commands, autocomplete, OAuth2 apps and settings UI'
status: To Do
assignee: []
created_date: '2026-12-17T21:20:11Z'
labels:
  - review-lows
dependencies: []
priority: low
ordinal: 175920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Leftovers from reviews of merged PRs, read against main on 2026-12-17 (carried-lows.md triage). Evidence in brackets. A PR touching the area takes any line; tick with the PR number or the decline reason.

- [ ] PR #260 commands: submitCommand cleanup (state.delete + clearPicks) leaves pending asks alive when the submit exitCommand is skipped by curCommand === cmd failing; forgetChannel(channel) in place of the two lines makes the cleanup caller-independent (interactions/commands.ts:903-904 — verified still open-coded; TASK-210 shipped the in-flight guard, not this).
- [ ] PR #260 r2 commands: autocompleteOptions sibling filter drops only _ !== branch while the submit collect also drops SubCommandOption states (commands.ts:786 vs :312/:336 — verified); a second branch state would emit a malformed leaf that 400s silently.
- [ ] PR #304(1) localuser: also validate typeof c.value === string || number in APPLICATION_COMMAND_AUTOCOMPLETE_RESPONSE so malformed choice values do not reach invoke submit (the choices filter checks c.name only — verified).
- [ ] PR #304(2) commands: guard typeof choice.name_localizations?.[I18n.lang] === string in renderAutocomplete (interactions/commands.ts:743 falls through with || choice.name — verified).
- [ ] PR #309(1) oauth2: treat a 404 on DELETE /oauth2/tokens/:id in executeRevoke as already-revoked (remove the stale card or reload) instead of showError (oauth2/authorizedApps.ts:181 — the non-true outcome path shows the error, verified).
- [ ] PR #309(3) oauth2: drop the redundant .clone() in fetchAuthorizedApps (oauth2/authorizedApps.ts:74 — verified still present).
- [ ] PR #309(2) settings: add a one-line JSDoc on Options.addRenderListener noting it fires on every generateHTML() (not only once) and runs before the returned div is attached (settings.ts:1772 — verified no doc).
- [ ] PR #309(4) oauth2: review statusEl (role=status already implies aria-live=polite; focusing a live region on empty-state removal can double-announce) and whether the app card h3 fits the settings card heading outline (oauth2/authorizedApps.ts:163).
- [ ] PR #276(4) user/I18n: optionally move formatCount's em-dash placeholder into I18n and tighten which string values formatCount accepts (the literal is still at localuser.ts:7891 — verified).
<!-- SECTION:DESCRIPTION:END -->
