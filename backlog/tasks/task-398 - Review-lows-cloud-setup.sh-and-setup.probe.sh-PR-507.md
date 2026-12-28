---
id: TASK-398
title: 'Review lows: cloud setup.sh and setup.probe.sh (PR #507)'
status: To Do
assignee: []
created_date: '2026-12-28T06:29:41Z'
labels:
  - review-lows
  - ci
  - cloud
dependencies: []
priority: low
type: chore
ordinal: 322960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Split from closed TASK-376 (PR #540) so cloud infra script lows stay tracked separately: (1) Pin real playwright-core --dry-run output format with a captured fixture; (2) limit root-installed packages to expected shape or locked nativeDeps list; (3) set DEBIAN_FRONTEND=noninteractive on root apt-get install and check 300s timeout; (4) merge pw_apt_update with existing apt-update retry loop; (5) move second pkill -KILL before root apt calls and check probe ordering against last runuser; (6) widen git config scrub or switch to allowlist; (7) prune objects reachable only from deleted refs or clone instead of copying .git; (8) add probe cases for dry-run failure with no header, count mismatch, apt install/update failure, and unsafe first-position token.
<!-- SECTION:DESCRIPTION:END -->
