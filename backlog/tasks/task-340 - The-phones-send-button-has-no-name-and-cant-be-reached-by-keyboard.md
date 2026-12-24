---
id: TASK-340
title: The phone's send button has no name and can't be reached by keyboard
status: To Do
assignee: []
created_date: '2026-12-24T08:05:21Z'
labels:
  - accessibility
dependencies: []
priority: medium
type: bug
ordinal: 264960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
app.html draws it as a bare img#mobileSend with a click handler: a screen reader gets no name and it is no Tab stop. Make it a button with an i18n-label, like its neighbours; that needs a new Send text, and the CSS and code that show and hide #mobileSend checked. Seen while doing TASK-325.
<!-- SECTION:DESCRIPTION:END -->
