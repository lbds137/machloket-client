---
id: TASK-41
title: Voice live-test pack
status: Deferred
assignee: []
created_date: '2026-11-19T22:20:00Z'
updated_date: '2026-12-28T14:36:10Z'
labels:
  - voice-media
  - probe-first
  - deferred
dependencies: []
priority: low
ordinal: 620
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Deferred on 12-28 (Lila). Trigger: next live voice-server test session.

Needs a live voice session (the family's trigger):
- startWS continuation after the url/ws-open awaits is not tied to its join: a leave then rejoin before it resumes lets the stale continuation proceed — join generation counter checked after each await.
- startVideo (`src/webpage/voice.ts:1042-1045`) guards its 100 ms `while (!this.cam)` wait only on `!this.open`: a leave and rejoin within 100 ms lets the stale loop attach to the new call's `cam` — same join-generation-counter class (from PR #167 review).
- V-3 AudioContext leak; V-4 uncertain.
- L11 Go Live/streams for DM call: keys never resolve (streamCreate handles only guild:), live/steamTokens never cleaned, streamCreate throws a bare "oops" unhandled; check whether the server even sends STREAM_CREATE for DMs.
- L15 audio node graph: giveMicTrack never disconnects the old MediaStreamSource; makeMicOuts creates a new streamDest without disconnecting the old (verify device switches don't cut audio).
The voice fixes are unit-tested only — no live voice-server run yet.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
TASK-285 covers V-3 (leave closes the speakers' AudioContexts and suspends the microphone's) and the L15 half about giveMicTrack; makeMicOuts still leaves its old streamDest connected. Added from the TASK-285 review, by reading the code only: (a) leave a call and rejoin it before the server's channel_id null answer arrives: voiceStateUpdate then disconnects us from the call just rejoined; check it live. (b) A speaker who leaves mid-call keeps their AudioContext until your own leave. (c) The Voice made for a watched stream is never reused, so its micContext stays suspended instead of closed.

From the PR #401 review, by reading: each rejoin of the same Voice also connects a new AnalyserNode (setupMic), beside makeMicOuts' new streamDest.
<!-- SECTION:NOTES:END -->
