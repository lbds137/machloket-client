# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: session-401.spec.ts >> switcher probe: delayed guild.memberReady landing while switcher is open
- Location: e2e/session-401.spec.ts:497:1

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: locator('.accountSwitcher')
Expected: visible
Timeout: 5000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" locator('.accountSwitcher') with timeout 5000ms
  - waiting for locator('.accountSwitcher')

```

```yaml
- button "Direct Messages"
- separator
- button "Mock Guild"
- separator
- button "Add a server"
- button "Discovery"
- button "Mock Guild":
  - heading "Mock Guild" [level=2]
- button "testuser online":
  - paragraph: testuser
  - paragraph: online
- button "Mute microphone" [pressed]
- button "Settings"
- separator
- text: Friend list
- button "Online"
- button "All"
- button "Pending"
- button "Blocked"
- button "Add friend"
- button "Pinned messages"
- text: Search
- button "Inbox"
- button "Member list"
- text: "Online friends:"
```

# Test source

```ts
  459 | 				}
  460 | 			},
  461 | 			{capture: true, passive: true},
  462 | 		);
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
> 559 | 	await expect(switcher).toBeVisible();
      |                         ^ Error: expect(locator).toBeVisible() failed
  560 | 	releaseMember();
  561 | 	await expect(page.locator("#loadingdiv")).not.toHaveClass(/loading/, {timeout: 10_000});
  562 | 	await page.waitForTimeout(300);
  563 | 	expect(await switcher.count()).toBe(1);
  564 | });
  565 | 
```