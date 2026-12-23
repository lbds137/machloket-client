---
id: TASK-298
title: The composer refuses some files without saying why
status: To Do
assignee: []
created_date: '2026-12-23T09:16:34Z'
labels:
  - bug
dependencies: []
priority: low
ordinal: 222960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found by the review of TASK-296, from code reading, not reproduced. (1) attachFiles in src/webpage/index.ts returns silently: with the file picker open, a timeout or a lost send permission means the chosen file vanishes with no message. (2) A channel that turns NSFW while open keeps an unlocked-looking box, because refreshComposerLock in channel.ts returns early behind the gate, so a pasted file does nothing. (3) While a command is being filled in, a pasted or uploaded file joins the draft and the command is sent without it; a dropped file is refused there. Pick one rule for all three ways in.
<!-- SECTION:DESCRIPTION:END -->
