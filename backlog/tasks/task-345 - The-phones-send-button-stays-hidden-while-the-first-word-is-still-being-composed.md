---
id: TASK-345
title: >-
  The phone's send button stays hidden while the first word is still being
  composed
status: Done
assignee: []
created_date: '2026-12-24T11:58:52Z'
updated_date: '2026-12-24T12:11:41Z'
labels: []
dependencies: []
priority: medium
type: bug
ordinal: 269960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Measured in the browser test on 2026-12-24 with composition events sent over CDP: typing one word (ok) into an empty box with a phone-style composition leaves #mobileSend hidden until the composition ends (a space, or a tap elsewhere). MarkDown.giveBox skips input and keyup events while isComposing, so mdBox's updateSend never runs. Android keyboards compose every word (not checked on a device), and since TASK-341 the box keeps its focus after a send, so a one-word reply is an ordinary case. The same skip holds back everything else on onUpdate, such as the mention popup. Show the button from the box's own text while composing, without redrawing the box. The probe: imeSetComposition per letter between a keyDown and keyUp of keyCode 229, then read the button's visibility.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
The button goes by what the box holds, and is brought up to date on every input event. The mention popup still waits for the word to be done.
<!-- SECTION:NOTES:END -->
