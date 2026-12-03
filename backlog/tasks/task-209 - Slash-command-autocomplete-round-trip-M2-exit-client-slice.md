---
id: TASK-209
title: Slash-command autocomplete round-trip (M2 exit client slice)
status: Done
assignee:
  - '@machloket-client'
created_date: '2026-12-03T22:22:00Z'
updated_date: '2026-12-03T23:46:00Z'
labels:
  - parity
  - M2
dependencies: []
priority: high
ordinal: 140920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The client half of the slash autocomplete round-trip. Server side is fully built and re-verified 2026-12-03: type-4 ApplicationCommandAutocomplete accepted at POST /interactions (InteractionSchema.ts:81, interactions/index.ts:62), focused-option validation (InteractionCommandOptions.ts:57,95-98,119), choices relayed to the invoker as gateway APPLICATION_COMMAND_AUTOCOMPLETE_RESPONSE {id, nonce, choices} (callback.ts:291-300). Client parses the flag and never reads it (commands.ts:888,896); an autocomplete option today is a bare text input. Spec: docs/local/m2-autocomplete-spec.md (driver-written, grounded, red-first). Unit of the December re-rank #1 (M2 exit).
<!-- SECTION:DESCRIPTION:END -->
