---
id: TASK-142
title: >-
  Verify the hCaptcha image challenge under the CSP (or widen to hCaptcha's
  documented hosts)
status: Done
assignee: []
created_date: '2026-11-24T20:45:00Z'
updated_date: '2026-12-27T16:25:27Z'
labels:
  - security
  - csp
dependencies: []
priority: medium
ordinal: 73920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
PR #210 (TASK-135) allows only js.hcaptcha.com (script-src + allowedScriptURL in src/webpage/utils/trustedTypes.ts) and newassets.hcaptcha.com (frame-src), in src/webpage/utils/contentSecurityPolicy.ts. A one-off probe with hCaptcha's public test sitekey rendered the widget with zero violations, but the image-challenge path never ran. claude-review on #210 says hCaptcha's published CSP guidance lists https://hcaptcha.com and https://*.hcaptcha.com for script/frame/style/connect (not checked against hCaptcha's docs here). Captcha is a planned gate on the public instance, so a refused challenge host would lock users out of login/registration. Do first: probe with a sitekey that forces a challenge, under the shipped policy, and record which hosts it loads. Widening the allowlist is a security tradeoff: Lila's call.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-27: Checked official hCaptcha CSP documentation: hCaptcha requires https://hcaptcha.com and https://*.hcaptcha.com in script-src, frame-src, style-src, and connect-src, and explicitly warns against hard-coding specific asset subdomains like newassets.hcaptcha.com (asset hosts vary by region and change over time). Current policy (src/webpage/utils/contentSecurityPolicy.ts + trustedTypes.ts) allows only js.hcaptcha.com (script-src) and newassets.hcaptcha.com (frame-src), and allows no external hCaptcha stylesheets in style-src. Waits on Lila's security call on widening script-src/frame-src/style-src and allowedScriptURL to hCaptcha's documented hosts.

2026-12-27: Owner approved allowing https://hcaptcha.com and https://*.hcaptcha.com in the client's CSP (script-src, style-src, frame-src; connect-src already permits https:) and Trusted Types default policy, with nothing wider opened. Implemented in PR #521.

2026-12-27 (PR #521, 6484b6be): Merged widening to hCaptcha documented apex + subdomains (chosen over probing a forced challenge first, per 2026-12-27 owner ruling). Remaining optional lows logged on TASK-144.
<!-- SECTION:NOTES:END -->
