---
id: TASK-313
title: The phone layout's header and search row are visibly out of line
status: Done
assignee: []
created_date: '2026-12-23T15:59:26Z'
updated_date: '2026-12-23T16:51:42Z'
labels: []
dependencies: []
priority: high
ordinal: 237960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Asked for by the owner (12-23) after seeing screenshots of the narrow layout. Measured at 500 px in the default Dark theme: the channel topic's middle is 2 px below the channel name's (26 against 24, the same in a wide window); the text in the open search box sits 2.9 px below the box's middle; the back arrows are 14 px glyphs beside 24 px icons; the search row is 55 px high against the header's 50, so the arrow moves down 3 px and across when the search opens. Fold in the header arrow's focus ring, cut off at the screen's left edge. Check the other phone views for the same faults (channel list header, composer, member list, settings). The header-icons.png pin holds the present topic position and has to be re-taken on purpose. Show the owner before and after pictures.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Survey at 412 px (12-23): the settings list starts 16 px right of the search box above it, and the accent colour swatch and volume slider sit 3 to 4 px in from their labels. Channel list header, composer and member list looked straight.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
The topic stands on the name's line, the back arrow is a 24 px icon in one place with search open or closed, search text is centered in its box at every width, and the settings list and its swatch and slider start at the edge of what is above them. e2e/alignment.spec.ts measures these.
<!-- SECTION:FINAL_SUMMARY:END -->
