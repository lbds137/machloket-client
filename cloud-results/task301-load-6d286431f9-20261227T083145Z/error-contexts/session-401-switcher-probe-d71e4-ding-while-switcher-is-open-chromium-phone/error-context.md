# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: session-401.spec.ts >> switcher probe: delayed guild.memberReady landing while switcher is open
- Location: e2e/session-401.spec.ts:497:1

# Error details

```
Error: expect(received).toBe(expected) // Object.is equality

Expected: 1
Received: 0
```

# Page snapshot

```yaml
- generic [ref=f1e2]:
  - generic [ref=f1e3]:
    - button "Direct Messages" [ref=f1e6] [cursor=pointer]
    - separator [ref=f1e8]
    - button "Mock Guild" [ref=f1e11] [cursor=pointer]
    - separator [ref=f1e12]
    - button "Add a server" [ref=f1e13] [cursor=pointer]
    - button "Discovery" [ref=f1e15] [cursor=pointer]
  - generic [ref=f1e17]:
    - button [ref=f1e18] [cursor=pointer]:
      - heading "Mock Guild" [level=2] [ref=f1e19]
    - generic [ref=f1e21]:
      - button "general" [ref=f1e23] [cursor=pointer]
      - button "after-dark" [ref=f1e27] [cursor=pointer]
    - generic [ref=f1e31]:
      - button [ref=f1e32] [cursor=pointer]:
        - generic [ref=f1e33]:
          - paragraph [ref=f1e34]: testuser
          - paragraph [ref=f1e35]: online
      - generic [ref=f1e36]:
        - button "Mute microphone" [pressed] [ref=f1e37] [cursor=pointer]
        - button "Settings" [ref=f1e39] [cursor=pointer]
  - separator [ref=f1e41]
  - generic [ref=f1e42]:
    - generic [ref=f1e43]:
      - generic [ref=f1e44]:
        - generic [ref=f1e45]: "#general"
        - generic [ref=f1e46] [cursor=pointer]: General discussion
      - button "Pinned messages" [ref=f1e48] [cursor=pointer]
      - generic [ref=f1e50]: Search
      - button "Inbox" [ref=f1e53] [cursor=pointer]
      - button "Member list" [ref=f1e55] [cursor=pointer]
    - generic [ref=f1e59]:
      - generic [ref=f1e63]:
        - generic [ref=f1e65]:
          - img [ref=f1e69] [cursor=pointer]
          - generic [ref=f1e70]:
            - generic [ref=f1e71]:
              - generic [ref=f1e72] [cursor=pointer]: HelperBot
              - generic [ref=f1e73]: BOT
              - generic [ref=f1e74]: 1/1/2025 at 11:55 AM
            - generic [ref=f1e76]:
              - generic [ref=f1e77]:
                - generic [ref=f1e79]: Forwarded
                - generic [ref=f1e80]: "• #general"
              - generic [ref=f1e81]: "Forwarded from earlier: the original answer, kept verbatim."
        - generic [ref=f1e83]: You have this user blocked, click to see the 2 blocked messages.
        - generic [ref=f1e86]:
          - img [ref=f1e90] [cursor=pointer]
          - generic [ref=f1e91]:
            - generic [ref=f1e92]:
              - generic [ref=f1e93] [cursor=pointer]: HelperBot
              - generic [ref=f1e94]: BOT
              - generic [ref=f1e95]: 1/1/2025 at 11:58 AM
            - generic [ref=f1e96]:
              - generic [ref=f1e97]: "Bot cards look like this:"
              - generic [ref=f1e98]:
                - generic [ref=f1e100]:
                  - paragraph [ref=f1e102]: CardBot
                  - generic [ref=f1e103]: CardBot
                  - generic [ref=f1e104] [cursor=pointer]: "Character: Juniper"
                  - paragraph [ref=f1e106]:
                    - generic [ref=f1e107]: Level 12 wanderer with a knack for finding trouble.
                  - generic [ref=f1e108]:
                    - generic [ref=f1e109]:
                      - text: Class
                      - paragraph [ref=f1e110]:
                        - generic [ref=f1e111]: Wanderer
                    - generic [ref=f1e112]:
                      - text: Level
                      - paragraph [ref=f1e113]:
                        - generic [ref=f1e114]: "12"
                  - generic [ref=f1e115]: CardBot • e2e • 1/1/2025, 11:58:00 AM
                - generic [ref=f1e117]:
                  - paragraph [ref=f1e118]: YouTube
                  - img [ref=f1e119] [cursor=pointer]
        - generic [ref=f1e123]:
          - generic [ref=f1e124]: "Need some details:"
          - button "Open form" [ref=f1e128] [cursor=pointer]
        - generic [ref=f1e130]:
          - img [ref=f1e134] [cursor=pointer]
          - generic [ref=f1e135]:
            - generic [ref=f1e136]:
              - generic [ref=f1e137] [cursor=pointer]: testuser
              - generic [ref=f1e138]: 1/1/2025 at 12:00 PM
            - generic [ref=f1e139]: Welcome to the mock guild!
        - generic [ref=f1e142]:
          - img [ref=f1e146] [cursor=pointer]
          - generic [ref=f1e147]:
            - generic [ref=f1e148]:
              - generic [ref=f1e149] [cursor=pointer]: HelperBot
              - generic [ref=f1e150]: BOT
              - generic [ref=f1e151]: 1/1/2025 at 12:01 PM
            - generic [ref=f1e152]: "Choose a notification role:"
            - textbox "Pick notification roles" [ref=f1e157]
        - generic [ref=f1e161]:
          - generic [ref=f1e162]: "Pick exactly one:"
          - textbox "Pick one role" [ref=f1e167]
      - generic [ref=f1e169]:
        - status
        - generic [ref=f1e170]:
          - button "Upload files" [ref=f1e171] [cursor=pointer]
          - generic [ref=f1e173]: Message in ⁨general⁩
          - generic [ref=f1e174]:
            - button "GIF" [ref=f1e175] [cursor=pointer]
            - button "Stickers" [ref=f1e177] [cursor=pointer]
          - button "Emojis" [ref=f1e179] [cursor=pointer]
```

# Test source

```ts
  463 | 	});
  464 | 
  465 | 	await page.evaluate((uid) => {
  466 | 		const loading = document.getElementById("loading")!;
  467 | 		const obs = new MutationObserver(() => {
  468 | 			if (!loading.classList.contains("doneloading")) {
  469 | 				obs.disconnect();
  470 | 				const info = JSON.parse(localStorage.getItem("userinfos")!) as {
  471 | 					users: Record<string, unknown>;
  472 | 					removals?: Record<string, {at: number}>;
  473 | 				};
  474 | 				delete info.users[uid];
  475 | 				info.removals = {...info.removals, [uid]: {at: Date.now()}};
  476 | 				localStorage.setItem("userinfos", JSON.stringify(info));
  477 | 			}
  478 | 		});
  479 | 		obs.observe(loading, {attributes: true, attributeFilter: ["class"]});
  480 | 	}, otherUid);
  481 | 
  482 | 	await page.locator("#userinfo").click();
  483 | 	const profile = page.locator(".profile");
  484 | 	await expect(profile).toBeVisible();
  485 | 	await profile.getByRole("button", {name: "Switch accounts"}).click();
  486 | 	const switcher = page.locator(".accountSwitcher");
  487 | 	await expect(switcher).toBeVisible();
  488 | 	await switcher.locator(".switchtable", {hasText: "Other"}).click();
  489 | 
  490 | 	await expect(page).toHaveURL(/\/login\?/);
  491 | 	const loginUrl = new URL(page.url());
  492 | 	expect(loginUrl.pathname).toBe("/login");
  493 | 	expect(loginUrl.searchParams.get("goback")).toBe(channelPath);
  494 | 	expect(identifies(mockInstance) - before).toBe(0);
  495 | });
  496 | 
  497 | test("switcher probe: delayed guild.memberReady landing while switcher is open", async ({
  498 | 	page,
  499 | 	mockInstance,
  500 | }) => {
  501 | 	void mockInstance;
  502 | 	await page.setViewportSize({width: 1280, height: 800});
  503 | 	await openMockChannel(page);
  504 | 	await page.evaluate(() => {
  505 | 		const info = JSON.parse(localStorage.getItem("userinfos")!);
  506 | 		const current = info.users[info.currentuser];
  507 | 		const uid = "other@example.test" + current.serverurls.wellknown;
  508 | 		info.users[uid] = {
  509 | 			...current,
  510 | 			email: "other@example.test",
  511 | 			username: "Other",
  512 | 			token: "e2e-other-token",
  513 | 			loggedin: true,
  514 | 		};
  515 | 		localStorage.setItem("userinfos", JSON.stringify(info));
  516 | 	});
  517 | 
  518 | 	let releaseMember!: () => void;
  519 | 	const memberHeld = new Promise<void>((r) => {
  520 | 		releaseMember = r;
  521 | 	});
  522 | 	await page.route(
  523 | 		"**/api/v9/guilds/*/members/*",
  524 | 		async (route) => {
  525 | 			await memberHeld;
  526 | 			await route.fallback();
  527 | 		},
  528 | 		{times: 1},
  529 | 	);
  530 | 
  531 | 	page.on("console", (msg) => {
  532 | 		const txt = msg.text();
  533 | 		if (txt.includes("[TASK301-MEMBER]")) console.log(txt);
  534 | 	});
  535 | 	await page.reload();
  536 | 	await expect(page.locator("#loading")).toHaveClass(/doneloading/, {timeout: 15_000});
  537 | 	await page.evaluate(() => {
  538 | 		const log = (tag: string, extra = "") => {
  539 | 			const de = document.documentElement;
  540 | 			console.log(
  541 | 				`[TASK301-MEMBER] ${tag} scroll=${window.scrollX},${window.scrollY} doc=${de.scrollWidth}x${de.scrollHeight} switcher=${Boolean(document.querySelector(".accountSwitcher"))} ${extra}`,
  542 | 			);
  543 | 		};
  544 | 		const origRemove = Element.prototype.remove;
  545 | 		Element.prototype.remove = function (this: Element) {
  546 | 			if (this.classList?.contains("accountSwitcher") || this.classList?.contains("switchtable")) {
  547 | 				log("REMOVE", `class=${this.className} stack=${new Error().stack?.replace(/\n/g, " | ")}`);
  548 | 			}
  549 | 			return origRemove.call(this);
  550 | 		};
  551 | 		window.addEventListener("scroll", () => log("WINDOW-SCROLL"), {capture: true, passive: true});
  552 | 	});
  553 | 
  554 | 	await page.locator("#userinfo").click();
  555 | 	const profile = page.locator(".profile");
  556 | 	await expect(profile).toBeVisible();
  557 | 	await profile.getByRole("button", {name: "Switch accounts"}).click();
  558 | 	const switcher = page.locator(".accountSwitcher");
  559 | 	await expect(switcher).toBeVisible();
  560 | 	releaseMember();
  561 | 	await expect(page.locator("#loadingdiv")).not.toHaveClass(/loading/, {timeout: 10_000});
  562 | 	await page.waitForTimeout(300);
> 563 | 	expect(await switcher.count()).toBe(1);
      |                                 ^ Error: expect(received).toBe(expected) // Object.is equality
  564 | });
  565 | 
```