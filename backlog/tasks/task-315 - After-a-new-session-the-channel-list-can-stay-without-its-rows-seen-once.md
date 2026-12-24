---
id: TASK-315
title: After a new session the channel list can stay without its rows (seen once)
status: Deferred
assignee: []
created_date: '2026-12-23T17:13:11Z'
updated_date: '2026-12-24T07:20:57Z'
labels: []
dependencies: []
priority: medium
ordinal: 239960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
e2e/composer-attachments.spec.ts (files picked before a new session still join their channel's draft) failed once in the cloud, 12-23, on commit a79f03b4. After the gateway closed with 4009 and the app identified again, the row for the channel general was missing from #channels for the rest of the test, about 30 s, while the loading screen was gone and the header still named the other channel. The app had also asked for GET /channels/1200000000000000205/messages/1200000000000000296, which the mock does not answer. The same test passed in the first pass of that same cloud run and 40 of 40 times on the Deck. Cause not known. The test itself does not wait for the new READY, so check first whether a click or a pick that lands between Identify and READY can leave the list empty for a person too.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
12-24: not reproduced, cause still unknown. 268 tries with the rows present every time: 11 READY/GUILD_CREATE delay and click cases, 36 history-delay, wait and CPU-slowdown cases, 178 fuzzed reconnects, and 43 repeats of the exact test under CPU slowdown.

Explained: the request for …/205/messages/…296. The spec's second channel copied the first one's last_message_id, and messages are looked up in one store for all channels, so opening it asked for a message it does not have. It happened in 7 of the 36 cases with the list intact, so it is not the cause. The fixture no longer has that id.

Hypothesis from reading the code, not confirmed by a run: the rows are drawn when the viewer's own member lands. If that lookup hangs or fails, nothing asks again until the server is opened again, so the list stays empty; the 30 s request limit would match what was seen.

Promote when: it is seen again, here or by a person. First thing to capture then: whether the lookup of the viewer's own member was answered.
<!-- SECTION:NOTES:END -->
