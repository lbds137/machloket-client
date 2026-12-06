---
id: TASK-160
title: cookieModeHosts keyed by host:port while the cookie slot is the hostname
status: Done
assignee: []
created_date: '2026-11-25T20:24:00Z'
updated_date: '2026-12-06T23:37:00Z'
labels:
  - auth
dependencies: []
priority: medium
ordinal: 91920
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
TASK-149 review: cookies ignore the port, and the cookie slot (utils.ts cookieSlot) is now the hostname, but cookieModeHosts (accountHeaders.ts) and credentialsFor still key by URL host incl. port. A header account on host:3002 next to a cookie account on host:3001 sends without credentials:include, so it doesn't carry the shared cookie, which is correct; check whether any path needs the hostname key (e.g. pendingLogouts host keys feeding cookieModeHosts) and pin it with a test.
<!-- SECTION:DESCRIPTION:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Landed in PR #275 (5ff0363d): keyed cookieModeHosts and credentialsFor() by hostname (cookieSlot / hostnameOf) across syncApiHostCaches, adduser, addPendingLogout, isCookieModeApi, adoptCookieSession, refreshAuthCookieFlag, and getapiurls, with cross-port unit pins in accountHeaders.test.ts and cookieLogin.test.ts.
<!-- SECTION:FINAL_SUMMARY:END -->
