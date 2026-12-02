---
id: TASK-196
title: Security dismissal log
status: To Do
assignee: []
created_date: '2026-12-02T20:52:00Z'
labels: []
dependencies: []
priority: low
ordinal: 127920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
One line per code-scanning alert dismissal: date, repo, alert number, rule, reason, evidence, who ratified. Per seyag:security-sweep.
<!-- SECTION:DESCRIPTION:END -->

## Dismissals

- 2026-12-02 machloket-client alert #103 `js/clear-text-storage-of-sensitive-data` (HIGH) at `src/webpage/utils/utils.ts:515` (followSessionPick's sessionStorage pick write): dismissed **false positive** by Lila (AskUserQuestion 12-02). Evidence: the stored value is a uid (email+wellknown) the app already keeps in clear-text localStorage inside the full account record, token included; the rule was dismissed 45x before on this storage model (all-time dismissed_by_rule). No credential newly exposed.
