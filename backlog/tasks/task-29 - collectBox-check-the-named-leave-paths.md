---
id: TASK-29
title: 'collectBox: check the named leave-paths'
status: Done
assignee: []
created_date: '2026-11-19T22:20:00Z'
updated_date: '2026-12-14T15:59:00Z'
labels:
  - probe-first
dependencies: []
priority: medium
ordinal: 500
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Reviewer-inferred claim (11-02): paths that leave with no channel focused skip collectBox — named sites `src/webpage/guild.ts:2555`, `src/webpage/localuser.ts:470`/:539/:2099; waiting files would drop on the next channel open. The home-page trip test passes, so that path keeps them. Check each named site with an e2e case before treating it as a bug.

(Line anchors may drift — re-grep the named file at unit time.)
<!-- SECTION:DESCRIPTION:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Landed in PR #325 (ab52968d). Probed all four named leave-paths (Guild.removePrevChannel, Localuser.gottenReady, Localuser.outoffocus/unload, Localuser.loadGuild) red-first in e2e/composer-attachments.spec.ts: waiting files already survived via fileExtange/keepWaitingFiles, but skipping collectBox leaked #pasteimage thumbnails onto non-channel screens and dropped non-input drafts (paste/emoji/MDReplace). Centralized leave teardown in Localuser.clearChannelFocus(), wired all leave-paths + Channel.getHTML, tightened Channel.collectBox (curCommand + markdown.txt clear), and pinned with 6 new e2e cases + 4 unit tests.
<!-- SECTION:FINAL_SUMMARY:END -->
