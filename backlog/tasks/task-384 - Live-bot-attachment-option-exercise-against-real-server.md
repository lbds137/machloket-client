---
id: TASK-384
title: Live bot attachment-option exercise against real server
status: Deferred
assignee: []
created_date: '2026-12-27T14:20:40Z'
updated_date: '2026-12-28T14:36:17Z'
labels:
  - parity
  - e2e-real
dependencies: []
priority: low
ordinal: 308960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Deferred on 12-28 (Lila). Trigger: next local e2e-real run (batch with TASK-234, TASK-360).

Split from TASK-27 so TASK-27 holds only the owner's real-phone native file-picker step. Client picker and upload wire flow are pinned in e2e/slash-command-attachment.spec.ts (PR #518). Remaining machine step: run one live end-to-end bot command with an attachment option against a real Spacebar server instance to confirm the server-side register and PUT wire contract.
<!-- SECTION:DESCRIPTION:END -->
