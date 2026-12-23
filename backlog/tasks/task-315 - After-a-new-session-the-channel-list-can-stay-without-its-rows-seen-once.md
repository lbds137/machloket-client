---
id: TASK-315
title: After a new session the channel list can stay without its rows (seen once)
status: To Do
assignee: []
created_date: '2026-12-23T17:13:11Z'
labels: []
dependencies: []
priority: medium
ordinal: 239960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
e2e/composer-attachments.spec.ts (files picked before a new session still join their channel's draft) failed once in the cloud, 12-23, on commit a79f03b4. After the gateway closed with 4009 and the app identified again, the row for the channel general was missing from #channels for the rest of the test, about 30 s, while the loading screen was gone and the header still named the other channel. The app had also asked for GET /channels/1200000000000000205/messages/1200000000000000296, which the mock does not answer. The same test passed in the first pass of that same cloud run and 40 of 40 times on the Deck. Cause not known. The test itself does not wait for the new READY, so check first whether a click or a pick that lands between Identify and READY can leave the list empty for a person too.
<!-- SECTION:DESCRIPTION:END -->
