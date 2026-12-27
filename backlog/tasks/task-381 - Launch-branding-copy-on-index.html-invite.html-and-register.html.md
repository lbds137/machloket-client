---
id: TASK-381
title: Launch branding copy on index.html, invite.html, and register.html
status: Done
assignee: []
created_date: '2026-12-27T07:07:38Z'
updated_date: '2026-12-27T08:35:38Z'
labels:
  - branding
  - owner-input
dependencies: []
priority: medium
ordinal: 305960
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
index.html still says 'Machloket: A Spacebar Client', lists Spacebar instances, and links to Spacebar's own invite; invite.html and register.html meta descriptions mention Spacebar too. Replace with hosted launch copy once Lila approves the wording.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-27 Draft hosted launch copy for Lila (before finalizing):
- index.html:
  - <title>: 'Machloket' (was 'Machloket: A Spacebar Client')
  - Top nav & footer: remove 'Spacebar Server' invite link; keep 'Open client' (and 'GitHub' / 'Translate' in footer).
  - Hero subtitle: 'Community chat, built on open-source software.' (was 'A modern, feature-rich Spacebar client')
  - Feature card 3 ('All Spacebar Features', mentions voice): 'Channels, threads, reactions, and more' / 'Organized channels, threads, direct messages, reactions, custom roles, and invites.' (drops Spacebar and voice, since voice/cam/screen-share are hidden at launch; also update card 2 image alt text to drop 'voice').
  - Feature card 4: 'Desktop & Mobile' / 'Use Machloket from your browser or install it on your phone to stay connected anywhere.'
  - Instance list section ('Spacebar-Compatible Instances:'): hide on hosted builds (when MACHLOKET_DEFAULT_INSTANCE_URL is set) or replace with a single 'Open Machloket' / sign-in CTA so new visitors aren't shown the public Spacebar instance list (updating e2e/smoke.spec.ts accordingly).
  - Footer tagline: 'Machloket — open-source chat (AGPL-3.0)' (was 'Machloket, an open-source Spacebar client').
- invite.html:
  - og:title: 'Machloket Invite' (was 'Invite')
  - og:description & meta description: 'Accept this invite to join a server on Machloket.' (was 'Accept this invite to a Spacebar server' / 'Invite link to a Spacebar server').
- register.html:
  - meta description & hidden h1: 'Create your Machloket account.' (was 'Register for a Spacebar instance!').
- Also spotted on login dialog (translations/en.json login.explorerNotice): currently says 'If you have created an account on the explorer, log in with the same credentials. These are the Spacebar credentials, they are global to all clients, no need to create a new account.' Recommend removing this notice on hosted builds (or altogether).

2026-12-27: Merged PR #512 (b3400f5c). Footer keeps 'Built on Spacebar and Fermo' with links to both projects; #instanceSection hidden on hosted builds only (both verified in built output). 2 claude-review rounds (r1 BLOCK 1M/3L, r2 PASS 0M/3L); r2 lows logged on TASK-370.
<!-- SECTION:NOTES:END -->
