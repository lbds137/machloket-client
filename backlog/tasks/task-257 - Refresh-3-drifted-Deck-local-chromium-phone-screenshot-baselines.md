---
id: TASK-257
title: Refresh 3 drifted Deck-local chromium-phone screenshot baselines
status: Done
assignee: []
created_date: '2026-12-21T01:11:00Z'
updated_date: '2026-12-23T09:34:48Z'
labels:
  - e2e
dependencies: []
priority: low
ordinal: 188920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Local playwright run on main (2026-12-20, after fca77d81 / 72a8fe0f while cloud-test ran under CI=1 skipping pinShot) failed 3 chromium-phone screenshot baselines: e2e/modal-validation.spec.ts (modal-errors.png, 2900 px on Submit button), e2e/notify-bar.spec.ts (notify-bar.png, 3 px on close icon), e2e/slash-perms.spec.ts (slash-popup.png, 306 px on top border). Inspect actual vs expected PNGs and refresh baselines if intentional.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-23: modal-errors.png is not a stale picture, so don't refresh it. The shared button:hover / button:focus-visible rule (style.css, fca77d81) outranks .interactionModalSubmit's own blue, so a bot form's Submit turns grey when hovered, tapped or focused. 4 of 4 runs. Fix the colour, and check the other coloured buttons (green join and accept, red delete) for the same loss.

2026-12-23, correcting the note above: the cause is a hypothesis from reading the code and the picture, not checked with computed styles. docs/design/interaction-states.md names .interactionModalSubmit among the filled buttons that may take the shared hover colour, so grey may be intended. First find which state (hover or focus-visible) the button is in when the picture is taken; if the colour loss is by design, refresh the picture, and if it should stay blue on hover, that look is Lila's call.

2026-12-23, checked with computed styles, replacing both notes above. The Submit button is blue at rest and grey only while hovered; after the test's tap it matches :hover and not :focus-visible. The cause is the general button:hover rule, which is older than fca77d81, so that commit did not cause it. The button has no hover rule of its own, while the green join and invite buttons and the bot buttons each keep a shade of their colour on hover. So the grey looks like an oversight (inferred, no record says it was meant). Fix: a darker or mixed blue for hover and focus-visible, then take the picture again. Why the 2026-10-24 picture shows blue after the same tap is not known.

Submit and Apply now stay blue on hover and focus, and that blue is darker at rest so the white label reads at 4.5:1. modal-errors.png and form-sheet-keyboard.png were taken again for the new look. slash-popup.png was right: the popup's top edge falls between two pixels, so a sliver of the chat image behind it got into the shot; the spec now hides the chat and the old picture matches. notify-bar.png matches as it is.
<!-- SECTION:NOTES:END -->
