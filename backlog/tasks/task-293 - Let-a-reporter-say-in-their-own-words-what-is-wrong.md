---
id: TASK-293
title: Let a reporter say in their own words what is wrong
status: Done
assignee: []
created_date: '2026-12-23T07:22:34Z'
updated_date: '2026-12-23T07:43:25Z'
labels:
  - reporting
dependencies: []
priority: high
ordinal: 217960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The report window (src/webpage/reporting/report.ts) sends no description, so a report carries only the menu path and the target ids. The server accepts an optional description of up to 4000 characters, stores it and puts it in the operator's email (server TASK-483; asked for by the server session 2026-12-23). Separate from TASK-282, which is about questions a menu itself defines.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The summary screen (the one with Submit) has a labelled, optional text box limited to 4000 characters
- [ ] #2 What is typed is sent as description; an empty or blank box sends no description
- [ ] #3 The text survives Back and a refused send
- [ ] #4 The server session is told when it is on main
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
The Submit screen of a report has an optional text box (4000 characters); its text goes out as description. Back leads from a failed send to the text. Checked against a real server.
<!-- SECTION:FINAL_SUMMARY:END -->
