---
id: TASK-210
title: >-
  submitCommand's in-flight guard misses a command started on another channel
  during the POST
status: To Do
assignee: []
created_date: '2026-12-03T23:07:00Z'
updated_date: '2026-12-03T23:07:00Z'
labels:
  - bug
  - composer
dependencies: []
priority: low
ordinal: 141920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found by fable round 2 on TASK-209 (out of diff, pre-existing). Trace: Channel.submitCommand (channel.ts:2375-2390) awaits cmd.submit, then guards with `this.curCommand === cmd` before exitCommand. That field is per-Channel: switching to channel B does not clear A's curCommand (the command front survives channel switches — curCommand.render re-renders it on view). So: submit in A, POST in flight, user moves to B and starts a DIFFERENT command (B.curCommand = cmd2; the shared #typebox now shows cmd2's front); A's POST succeeds; A's guard still passes; exitCommand() tears the SHARED typebox down — cmd2's front is cleared while B.curCommand stays === cmd2 (boxEnabled false, chip state live, no front). Inconsistent composer state on B. Fix shape: also require the typebox to still show THIS command (e.g. this === localuser.channelfocus, or compare the front's identity) before the teardown — decide at unit time; write a red-first pin either way.
<!-- SECTION:DESCRIPTION:END -->
