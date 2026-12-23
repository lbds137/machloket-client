---
id: TASK-285
title: Leaving a voice call lets go of the microphone and the audio it opened
status: In Progress
assignee: []
created_date: '2026-12-23T01:47:08Z'
updated_date: '2026-12-23T02:03:35Z'
labels:
  - voice-media
dependencies: []
priority: medium
ordinal: 209960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found in the weekly upstream check (Fermo 8f6b4740 rewrites this code; ours is a smaller fix). (1) giveMicTrack keeps a microphone granted after the call was left: join() sets open at once and getUserMedia can answer later, and a second leave() returns early, so nothing stops the track. (2) setNewDefualtDevice opens the chosen microphone even with no call, and nothing stops it. (3) leave() never closes the AudioContext made per speaker, nor suspends the one for the microphone, and a new microphone leaves the old source connected. Not covered: a speaker who leaves mid-call keeps their audio context until your own leave, because whether a rejoin fires ontrack again needs a live call (TASK-41).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A microphone granted after the call was left is stopped
- [ ] #2 Choosing a microphone outside a call leaves no microphone running
- [ ] #3 Leaving a call closes every speaker's audio context and suspends the microphone's
- [ ] #4 Changing the microphone in a call disconnects the old one
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
On branch voice-mic-release. The review added two siblings, both fixed here: the System default microphone and a camera, each granted after the call ended.
<!-- SECTION:NOTES:END -->
