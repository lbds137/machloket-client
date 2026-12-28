---
id: TASK-143
title: Benchmark the sound editor's closure interpreter in the audio worklet
status: Done
assignee: []
created_date: '2026-11-24T20:45:00Z'
updated_date: '2026-12-28T11:16:13Z'
labels:
  - audio
  - perf
dependencies: []
priority: low
ordinal: 74920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
TASK-135 replaced new Function in src/webpage/audio/worklet/voice.ts with a closure interpreter (parseExpression/unary/binary); each sample now walks closures instead of one compiled expression. claude-review on PR #210 flagged possible underruns for deep formulas x sample rate x voices. Microbenchmark the editor's custom voice at 48 kHz in the worklet; act only on a measured problem.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Measured 2026-12-28 in headless Chromium 160 against production /assets/worklet-C4YGe43Z.js at 48 kHz (2.667 ms per 128-frame quantum; 1 s = 48,000 samples = 375 quanta; nanCount=0 across all cases; Layer 2 max |closure-native| = 0.000e+0). Shipped editor zip (1 custom voice, 150 ms): 26.10 ms median (2.6% RT, 0.070 ms/q). Editor custom voice (15 nodes, depth 6) sustained 1000 ms: 1v 70.40 ms (7.0% RT, 0.188 ms/q; isolated closure 17.90 ms vs native 7.40 ms, 2.42x), 4v 139.10 ms (13.9% RT), 8v 198.60 ms (19.9% RT; 8 concurrent start plays 269.10 ms / 26.9% RT), 16v 414.50 ms (41.4% RT), 32v 564.20 ms (56.4% RT, 1.505 ms/q; isolated closure p99/max 1.6 ms < 2.667 ms). Synthetic 74-node depth-16 stress formula: 1v 119.10 ms (11.9% RT), 8v 708.70 ms (70.9% RT, closure max 2.4 ms < 2.667 ms), 16v 1360.50 ms (136.1% RT, 3.628 ms/q), 32v 2420.80 ms (242.1% RT, 6.455 ms/q; 3.5-4.1x vs native). Scope: /audio is only the standalone .jasf editor (1 voice x 150 ms); chat notifications (notificationSound.ts) play .ogg/.mp3 and do not use the worklet. Verdict: no measured problem; closed with no code change.
<!-- SECTION:NOTES:END -->
