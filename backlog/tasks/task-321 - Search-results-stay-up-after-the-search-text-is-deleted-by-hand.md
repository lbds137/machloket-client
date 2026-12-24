---
id: TASK-321
title: Search results stay up after the search text is deleted by hand
status: Done
assignee: []
created_date: '2026-12-23T19:31:00Z'
updated_date: '2026-12-24T08:05:19Z'
labels: []
dependencies: []
priority: low
ordinal: 245960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Over 600px, deleting the text in the header's search box turns the clear icon back into a magnifier but runs no search, so the results panel stays with no visible way to close it. Same after opening a result: hideSearchDiv has no rule over 600px. Enter in the empty box or changing channel clears it. Older than PR #433, which made it show with the member list closed too (results were drawn at zero opacity there before). From code reading in that PR's review; the panel staying up after a result was opened was also seen in a browser.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Merged in #447 (08f809da).
<!-- SECTION:NOTES:END -->
