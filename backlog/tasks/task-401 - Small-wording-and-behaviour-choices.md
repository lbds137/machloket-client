---
id: TASK-401
title: Small wording and behaviour choices
status: To Do
assignee: []
created_date: '2026-12-28T10:21:55Z'
labels:
  - ux
dependencies: []
priority: low
ordinal: 325960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Do not build yet — pending owner decision on wording and behaviour.

- **stage_instances (TASK-65):** Today: stage channel topic/status info from the server is ignored, so stage channels show no live stage topic or state. Change to: show the live stage topic/status banner (or keep hidden explicitly while voice/stage stays disabled for launch).
- **Required form fields (TASK-65):** Today: forms record `required: true` internally without checking it before submit, so submitting an empty required field still sends a request and waits for a server error. Change to: block submit client-side and highlight the missing required field inline before sending.
- **Password vs. second factor order when turning on an authenticator (TASK-65):** Today: turning on an authenticator asks for the password in the form, and if the server requires a second-factor check afterward, a separate MFA prompt pops up after submit. Change to: confirm the existing second factor up front (or combine into one step) before submitting the new authenticator setup.
- **Wording while waiting on a 429 rate limit (TASK-65):** Today: when a form hits a rate limit (up to 30 s retry-after), it waits silently with only a busy submit button and no explanation. Change to: show a brief status message/spinner (e.g., "Too many requests — retrying in a moment…") while waiting.
- **Raw error messages (TASK-65):** Today: network or unreadable-body failures show raw browser engine strings such as "Failed to fetch" or JSON parse text inside the failure notice. Change to: show plain, human-friendly text (e.g., "Couldn't reach the server — check your connection and try again") instead of raw engine text.
- **Recovery bar height with the keyboard open (TASK-65):** Today: on a phone with the on-screen keyboard open, the account-recovery warning bar keeps its full height and crowds the chat/input area. Change to: make the recovery bar compact/single-line when the mobile keyboard is open.
- **Refused archived-forum search (TASK-64):** Today: if loading or searching archived forum posts fails, the error is console-only and Next stays disabled (at <=25 posts), leaving no way to retry without changing filters or reopening the forum. Change to: show an inline error notice with a Retry button inside the forum post list.
- **Emoji card that says "private" (TASK-64):** Today: tapping an emoji owned by an application/bot (no source server) opens a card saying the emoji is from a "private" server. Change to: show the owning application's name (and icon if present) as the emoji's source instead of "private".
- **History message that can't be shown (TASK-46):** Today: if one malformed message in a history page throws while rendering, the whole page fails as retry-later and older history above it stays unreachable on every scroll. Change to: skip the broken message or show a small "This message couldn't be displayed" placeholder so older history still loads.
<!-- SECTION:DESCRIPTION:END -->
