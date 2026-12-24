---
id: TASK-314
title: >-
  An image the server could not fetch shows as a file card, not as a broken
  image
status: Done
assignee: []
created_date: '2026-12-23T16:34:52Z'
updated_date: '2026-12-24T08:05:17Z'
labels: []
dependencies: []
priority: medium
ordinal: 238960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The server (its PR #557, merged 12-23, deploy not checked) now stores component images itself. One it cannot fetch arrives with loading_state 3, a proxy_url that answers 404, and no content_type. The gallery needs an image content_type to draw a picture, so it probably falls to a file card (read by the server session, not run here). The owner's ruling, as relayed, is that it shows as a broken image. Component media is also no longer in the message's attachments; check that nothing here relied on that.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Merged in #446 (b185478a).
<!-- SECTION:NOTES:END -->
