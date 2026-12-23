---
id: TASK-303
title: A tablet always starts with the member list closed, whatever was chosen before
status: To Do
assignee: []
created_date: '2026-12-23T12:45:04Z'
labels: []
dependencies: []
priority: low
ordinal: 227960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
On a touch device index.ts unchecks #memberlisttoggle at start and ignores the stored memberNotChecked choice, though toggling the switch in a wide window writes that same key. In a wide touch window the list could open as it was left, as on a computer. From the review of PR 421; related to TASK-302.
<!-- SECTION:DESCRIPTION:END -->
