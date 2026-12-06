---
id: TASK-198
title: >-
  Mention chips are a raw accent text backdrop: under bright accents they fail
  AA badly
status: Done
assignee: []
created_date: '2026-12-02T22:05:00Z'
updated_date: '2026-12-06T19:59:00Z'
labels: []
dependencies: []
priority: medium
ordinal: 129920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
TASK-193 cross-family review (fable, FAIL round, S3): --mention (themes.css, Dark-Accent block) stays raw per the spec's keep-raw list, but it is a TEXT BACKDROP - .mentionMD::before/::after (style.css:4458, :4462) paint the chip and primary text sits on it. Measured on real engines by the reviewer: at accent #ffffff, primary text on the chip = 2.493:1 and 1.152:1 on hover (at the default #5865F2: 5.403 and 4.318 - pass). Same class as --reply-highlight (clamped in TASK-193 because it is a backdrop, not content) - kept raw only for the owner's 'highlights' wording. Fix = clamp --mention through --accent-mix (or give the chip its own text color): the owner decides whether mention chips count as accent content or backdrops. Promote when: Lila rules on chips, or the next Dark-Accent/theme contrast pass starts.

RULED (Lila, 2026-12-02, via the session's ask): CHIPS ARE BACKDROPS — clamp --mention through --accent-mix like --reply-highlight (TASK-193 precedent). The chip keeps the accent family look; primary text on it clears 4.5:1 at every accent. Implementation rides the next Dark-Accent/theme PR.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Shipped in PR #271 (1cb54f15, 2026-12-06): Dark-Accent --mention clamped to color-mix(in srgb, var(--accent-mix) 60%, transparent), pinning primary text >=4.5:1 both resting (>=5.71) and hovered (>=4.83 on page, >=4.55 on .mentioned) at every accent. Severe protanopia (1.0) dip of 4.44 on hovered chip at #5865F2 accepted as-is under smallest-bends ruling (resting >5.3 across all CVD modes).
<!-- SECTION:NOTES:END -->
