import {expect} from "@playwright/test";
import {openMockChannel, authedTest as test} from "./fixtures";

// A dead session found mid-use routes to /login (apiFetch.handleUnauthorized). The 401 path
// engages only for a request whose headers the account builder tagged (TASK-148), so this
// runs through the real Localuser.headers: the send XHR's 401, then the /users/@me probe.
test.beforeEach(({mockInstance}) => {
	// mount the mock's routes; the handle stays unread
	void mockInstance;
});

const identifies = (mock: {gatewayFrames: {fromApp: unknown[]}}) =>
	mock.gatewayFrames.fromApp.filter((f) => (f as {op?: number}).op === 2).length;

// Gateway close 4004 is the server's "authentication failed": a token that died while the app
// was closed meets it at the next IDENTIFY. It takes the same verified path (TASK-147).
test("a gateway closing 4004 on a dead session routes to /login", async ({page, mockInstance}) => {
	await openMockChannel(page);
	const probes: string[] = [];
	await page.route("**/api/v9/users/@me", async (route) => {
		const req = route.request();
		probes.push(`${req.method()} ${req.url()} ${await req.headerValue("authorization")}`);
		await route.fulfill({status: 401, json: {message: "401: Unauthorized", code: 0}});
	});
	mockInstance.identifyCloses = 4004;
	const before = identifies(mockInstance);

	await page.reload();

	await expect(page).toHaveURL(/\/login/);
	expect(probes).toEqual([`GET ${mockInstance.api}/users/@me ${mockInstance.token}`]);
	// A dead session is routed out, never retried.
	expect(identifies(mockInstance) - before).toBe(1);
});

// A 4004 whose probe does not find the session dead - it answers alive (REST accepts the token
// the gateway refused: a server bug or a token-rotation race) or gives no verdict (5xx, 429, no
// answer) - retries IDENTIFY once on its own; a second 4004 shows a Retry button on the loading
// screen instead of a dead end, and a Retry never re-arms the automatic one (TASK-157). The
// Retry state's line names what the probe found (TASK-172).
for (const [name, probeAnswer, retryLine] of [
	[
		"finds the session alive",
		{status: 200, json: {id: "1", username: "alive"}},
		"The instance refused the connection, but your session is still valid. Retry, or switch accounts if it keeps happening.",
	],
	[
		"gets no verdict",
		{status: 503, json: {message: "Service unavailable", code: 0}},
		"The instance refused the connection and didn't answer a session check. Retry, or switch accounts if it keeps happening.",
	],
] as const) {
	test(`a gateway closing 4004 while the probe ${name} retries once, then offers Retry`, async ({
		page,
		mockInstance,
	}) => {
		await openMockChannel(page);
		const retry = page.locator("#gatewayRetry");
		await expect(retry).toBeHidden();
		let probes = 0;
		await page.route("**/api/v9/users/@me", async (route) => {
			probes++;
			await route.fulfill(probeAnswer);
		});
		mockInstance.identifyCloses = 4004;
		const before = identifies(mockInstance);

		await page.reload();

		await expect(retry).toBeVisible();
		// One automatic retry: two IDENTIFYs, each refused and probed, and no third on its own.
		expect(identifies(mockInstance) - before).toBe(2);
		expect(probes).toBe(2);
		await expect(page.locator("#load-desc")).toHaveText(retryLine);
		// The offer announces itself: focus lands on the button, and the line above it is a
		// polite live region (TASK-174).
		await expect(retry).toBeFocused();
		await expect(page.locator("#load-desc")).toHaveAttribute("role", "status");
		// No verdict of death: the account stays stored as logged in, and no /login.
		await expect
			.poll(() =>
				page.evaluate(() => {
					const users = JSON.parse(localStorage.getItem("userinfos") ?? "{}").users ?? {};
					return Object.values(users).map((u) => (u as {loggedin?: boolean}).loggedin);
				}),
			)
			.toEqual([true]);
		expect(page.url()).not.toMatch(/\/login/);

		// A Retry while the gateway still refuses: one IDENTIFY, then the button again.
		await retry.click();
		await expect.poll(() => probes).toBe(3);
		await expect(retry).toBeVisible();
		expect(identifies(mockInstance) - before).toBe(3);

		// The gateway accepts the session again: Retry connects and the app loads.
		await page.unroute("**/api/v9/users/@me");
		mockInstance.identifyCloses = undefined;
		await retry.click();
		await expect(page.locator("#loading")).toHaveClass(/doneloading/);
		await expect(retry).toBeHidden();
		expect(identifies(mockInstance) - before).toBe(4);
		expect(probes).toBe(3);
	});
}

// A server that answers IDENTIFY with READY, then closes 4004 while REST finds the session alive,
// must not loop: READY alone does not re-arm the automatic retry, so the second refusal offers
// Retry instead of a third IDENTIFY (TASK-173).
test("a gateway that sends READY then closes 4004 retries once, then offers Retry", async ({
	page,
	mockInstance,
}) => {
	await openMockChannel(page);
	const retry = page.locator("#gatewayRetry");
	let probes = 0;
	await page.route("**/api/v9/users/@me", async (route) => {
		probes++;
		await route.fulfill({status: 200, json: {id: "1", username: "alive"}});
	});
	mockInstance.readyThenCloses = 4004;
	const before = identifies(mockInstance);

	await page.reload();

	await expect(retry).toBeVisible();
	// The line the offer set stands once the retried socket's init settles: "Loaded" must not
	// clobber the Retry state's line while the button is still up (TASK-172).
	await expect(page.locator("#load-desc")).toHaveText(
		"The instance refused the connection, but your session is still valid. Retry, or switch accounts if it keeps happening.",
	);
	expect(identifies(mockInstance) - before).toBe(2);
	expect(probes).toBe(2);
	expect(page.url()).not.toMatch(/\/login/);
});

test("a send refused because the session died routes to /login", async ({page}) => {
	await openMockChannel(page);
	const probes: (string | null)[] = [];
	await page.route("**/api/v9/channels/*/messages", async (route) => {
		if (route.request().method() !== "POST") return route.fallback();
		await route.fulfill({status: 401, json: {message: "401: Unauthorized", code: 0}});
	});
	await page.route("**/api/v9/users/@me", async (route) => {
		probes.push(await route.request().headerValue("authorization"));
		await route.fulfill({status: 401, json: {message: "401: Unauthorized", code: 0}});
	});

	await page.locator("#typebox").click();
	await page.keyboard.type("sent on a dead session");
	await page.locator("#mobileSend").tap();

	await expect(page).toHaveURL(/\/login/);
	expect(probes.length).toBe(1);
	expect(probes[0]).toBeTruthy();
});

// TASK-2(a): confirmed 401 on a guild channel carries ?goback=<current path> to /login, and
// signing back in returns straight to that channel instead of /channels/@me.
test("a confirmed 401 routes to /login?goback=<current channel> and re-login returns there", async ({
	page,
}) => {
	await openMockChannel(page);
	const channelPath = new URL(page.url()).pathname;
	expect(channelPath).toMatch(/^\/channels\/\d+\/\d+$/);

	await page.route("**/api/v9/channels/*/messages", async (route) => {
		if (route.request().method() !== "POST") return route.fallback();
		await route.fulfill({status: 401, json: {message: "401: Unauthorized", code: 0}});
	});
	await page.route("**/api/v9/users/@me", async (route) => {
		await route.fulfill({status: 401, json: {message: "401: Unauthorized", code: 0}});
	});

	await page.locator("#typebox").click();
	await page.keyboard.type("trigger 401 goback");
	await page.locator("#mobileSend").tap();

	await expect(page).toHaveURL(/\/login\?/);
	const loginUrl = new URL(page.url());
	expect(loginUrl.pathname).toBe("/login");
	expect(loginUrl.searchParams.get("goback")).toBe(channelPath);

	// Restore working API responses, then complete sign-in on /login?goback=...
	await page.unroute("**/api/v9/channels/*/messages");
	await page.unroute("**/api/v9/users/@me");

	const loginForm = page.locator(".FormSettings", {
		has: page.getByRole("button", {name: "Login", exact: true}),
	});
	const loginSubmit = loginForm.getByRole("button", {name: "Login", exact: true});
	await expect(loginSubmit).toBeEnabled();
	await loginForm
		.locator(".optionElement", {has: page.getByText("Email:", {exact: true})})
		.locator("input")
		.fill("testuser@example.test");
	await loginForm
		.locator(".optionElement", {has: page.getByText("Password:", {exact: true})})
		.locator("input")
		.fill("e2e-mock-password");
	await loginSubmit.click();

	await expect(page).toHaveURL(
		new RegExp(channelPath.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$"),
	);
	await expect(page.locator("#loading")).toHaveClass(/doneloading/, {timeout: 15_000});
	await expect(page.locator("#channelname")).toHaveText("#general");
});

// PR #313(4): /channels boot-refusal (account tombstoned while startCookieMigration awaits
// discovery) routes through routeToLoginOnce() and carries ?goback=<current channel>.
test("a /channels boot refusal while migration awaits discovery carries ?goback=<current channel>", async ({
	page,
	mockInstance,
}) => {
	await openMockChannel(page);
	const channelPath = new URL(page.url()).pathname;
	expect(channelPath).toMatch(/^\/channels\/\d+\/\d+$/);

	// Drop the cached authCookie flag so startCookieMigration runs discovery on the reload.
	const bootingUid = await page.evaluate(() => {
		const info = JSON.parse(localStorage.getItem("userinfos")!) as {
			users: Record<string, {serverurls?: {authCookie?: boolean}}>;
			currentuser: string;
		};
		delete info.users[info.currentuser].serverurls?.authCookie;
		localStorage.setItem("userinfos", JSON.stringify(info));
		return info.currentuser;
	});

	// While boot awaits /policies/instance/domains, simulate another tab logging the account out.
	// `{times: 1}` keeps the handler from re-firing when /login's InstancePicker later probes domains.
	await page.route(
		"**/api/v9/policies/instance/domains",
		async (route) => {
			await page.evaluate((uid) => {
				const info = JSON.parse(localStorage.getItem("userinfos")!) as {
					users: Record<string, unknown>;
					currentuser: string | null;
					removals?: Record<string, {at: number}>;
				};
				delete info.users[uid];
				info.currentuser = null;
				info.removals = {...info.removals, [uid]: {at: Date.now()}};
				localStorage.setItem("userinfos", JSON.stringify(info));
			}, bootingUid);
			await route.fallback();
		},
		{times: 1},
	);

	const before = identifies(mockInstance);
	// `waitUntil: "commit"`: top-level await initChannelsPage() can trigger the /login redirect
	// before the reloaded /channels document fires `load`.
	await page.reload({waitUntil: "commit"});

	await expect(page).toHaveURL(/\/login\?/);
	const loginUrl = new URL(page.url());
	expect(loginUrl.pathname).toBe("/login");
	expect(loginUrl.searchParams.get("goback")).toBe(channelPath);
	expect(identifies(mockInstance) - before).toBe(0);
});

// PR #313(4): switcher late-refusal (picked account tombstoned after the pre-check and after
// unload() has already torn down the current session) routes through routeToLoginOnce() and
// carries ?goback=<current channel>.
test("a switcher late refusal carries ?goback=<current channel>", async ({page, mockInstance}) => {
	await page.setViewportSize({width: 1280, height: 800});
	await openMockChannel(page);
	const channelPath = new URL(page.url()).pathname;
	expect(channelPath).toMatch(/^\/channels\/\d+\/\d+$/);

	// Seed a second logged-in account and reload so Localuser.users holds both rows.
	const otherUid = await page.evaluate(() => {
		const info = JSON.parse(localStorage.getItem("userinfos")!) as {
			users: Record<
				string,
				{
					email: string;
					username?: string;
					token?: string;
					loggedin?: boolean;
					serverurls: {wellknown: string};
				}
			>;
			currentuser: string;
		};
		const current = info.users[info.currentuser];
		const uid = "other@example.test" + current.serverurls.wellknown;
		info.users[uid] = {
			...current,
			email: "other@example.test",
			username: "Other",
			token: "e2e-other-token",
			loggedin: true,
		};
		localStorage.setItem("userinfos", JSON.stringify(info));
		return uid;
	});

	await page.reload();
	await expect(page.locator("#loading")).toHaveClass(/doneloading/, {timeout: 15_000});
	const before = identifies(mockInstance);

	page.on("console", (msg) => {
		const txt = msg.text();
		if (txt.includes("[TASK301-ALERT]")) console.log(txt);
	});
	await page.evaluate(() => {
		let rowClicked = false;
		const log = (tag: string, extra = "") => {
			const de = document.documentElement;
			const loading = document.getElementById("loading")?.className ?? "";
			const mlt = (document.getElementById("memberlisttoggle") as HTMLInputElement | null)?.checked;
			const msg = `[TASK301-ALERT] ${tag} scroll=${window.scrollX},${window.scrollY} doc=${de.scrollWidth}x${de.scrollHeight} client=${de.clientWidth}x${de.clientHeight} loading="${loading}" mlt=${mlt} switcher=${Boolean(document.querySelector(".accountSwitcher"))} ${extra}`;
			console.log(msg);
		};
		const origRemove = Element.prototype.remove;
		Element.prototype.remove = function (this: Element) {
			if (this.classList?.contains("switchtable") && !rowClicked) {
				rowClicked = true;
			}
			if (this.classList?.contains("accountSwitcher") && !rowClicked) {
				log("EARLY-REMOVE-SWITCHER", `stack=${new Error().stack?.replace(/\n/g, " | ")}`);
			}
			return origRemove.call(this);
		};
		const origAdd = DOMTokenList.prototype.add;
		DOMTokenList.prototype.add = function (this: DOMTokenList, ...tokens: string[]) {
			if (tokens.includes("removeElm") && this.contains("accountSwitcher") && !rowClicked) {
				log("EARLY-REMOVEELM-SWITCHER", `stack=${new Error().stack?.replace(/\n/g, " | ")}`);
			}
			return origAdd.apply(this, tokens);
		};
		window.addEventListener("scroll", () => log("WINDOW-SCROLL"), {capture: true, passive: true});
		window.visualViewport?.addEventListener("scroll", () => log("VV-SCROLL"), {passive: true});
		window.visualViewport?.addEventListener("resize", () => log("VV-RESIZE"), {passive: true});
		window.addEventListener("pagehide", () => log("PAGEHIDE"));
		for (const type of ["wheel", "touchmove", "keydown"] as const) {
			document.addEventListener(
				type,
				(ev) => {
					if (document.querySelector(".accountSwitcher")) {
						const t = ev.target as Element | null;
						log(`DOC-${type.toUpperCase()}`, `target=${t?.tagName}#${t?.id}.${t?.className}`);
					}
				},
				{capture: true, passive: true},
			);
		}
		document.addEventListener(
			"click",
			(ev) => {
				const sw = document.querySelector(".accountSwitcher");
				const t = ev.target as Element | null;
				if (sw && t && !sw.contains(t)) {
					log("OUTSIDE-CLICK", `target=${t.tagName}#${t.id}.${t.className}`);
				}
			},
			{capture: true, passive: true},
		);
	});

	// Tombstone the picked account in the narrow window right after showAccountSwitcher tears
	// down the current session and toggles #loading, before persistAccountSwitch reads the store.
	await page.evaluate((uid) => {
		const loading = document.getElementById("loading")!;
		const obs = new MutationObserver(() => {
			if (!loading.classList.contains("doneloading")) {
				obs.disconnect();
				const info = JSON.parse(localStorage.getItem("userinfos")!) as {
					users: Record<string, unknown>;
					removals?: Record<string, {at: number}>;
				};
				delete info.users[uid];
				info.removals = {...info.removals, [uid]: {at: Date.now()}};
				localStorage.setItem("userinfos", JSON.stringify(info));
			}
		});
		obs.observe(loading, {attributes: true, attributeFilter: ["class"]});
	}, otherUid);

	await page.locator("#userinfo").click();
	const profile = page.locator(".profile");
	await expect(profile).toBeVisible();
	await profile.getByRole("button", {name: "Switch accounts"}).click();
	const switcher = page.locator(".accountSwitcher");
	await expect(switcher).toBeVisible();
	await switcher.locator(".switchtable", {hasText: "Other"}).click();

	await expect(page).toHaveURL(/\/login\?/);
	const loginUrl = new URL(page.url());
	expect(loginUrl.pathname).toBe("/login");
	expect(loginUrl.searchParams.get("goback")).toBe(channelPath);
	expect(identifies(mockInstance) - before).toBe(0);
});

test("switcher probe: 4x CPU throttle during late refusal click", async ({page, mockInstance}) => {
	await page.setViewportSize({width: 1280, height: 800});
	await openMockChannel(page);
	const channelPath = new URL(page.url()).pathname;
	const otherUid = await page.evaluate(() => {
		const info = JSON.parse(localStorage.getItem("userinfos")!);
		const current = info.users[info.currentuser];
		const uid = "other@example.test" + current.serverurls.wellknown;
		info.users[uid] = {
			...current,
			email: "other@example.test",
			username: "Other",
			token: "e2e-other-token",
			loggedin: true,
		};
		localStorage.setItem("userinfos", JSON.stringify(info));
		return uid;
	});

	const cdp = await page.context().newCDPSession(page);
	await cdp.send("Emulation.setCPUThrottlingRate", {rate: 4});

	await page.reload();
	await expect(page.locator("#loading")).toHaveClass(/doneloading/, {timeout: 15_000});
	const before = identifies(mockInstance);

	page.on("console", (msg) => {
		const txt = msg.text();
		if (txt.includes("[TASK301-CPU4]")) console.log(txt);
	});
	await page.evaluate(() => {
		let rowClicked = false;
		const log = (tag: string, extra = "") => {
			const de = document.documentElement;
			console.log(
				`[TASK301-CPU4] ${tag} scroll=${window.scrollX},${window.scrollY} doc=${de.scrollWidth}x${de.scrollHeight} switcher=${Boolean(document.querySelector(".accountSwitcher"))} ${extra}`,
			);
		};
		const origRemove = Element.prototype.remove;
		Element.prototype.remove = function (this: Element) {
			if (this.classList?.contains("switchtable") && !rowClicked) rowClicked = true;
			if (this.classList?.contains("accountSwitcher") && !rowClicked) {
				log("EARLY-REMOVE-SWITCHER", `stack=${new Error().stack?.replace(/\n/g, " | ")}`);
			}
			return origRemove.call(this);
		};
		const origAdd = DOMTokenList.prototype.add;
		DOMTokenList.prototype.add = function (this: DOMTokenList, ...tokens: string[]) {
			if (tokens.includes("removeElm") && this.contains("accountSwitcher") && !rowClicked) {
				log("EARLY-REMOVEELM-SWITCHER", `stack=${new Error().stack?.replace(/\n/g, " | ")}`);
			}
			return origAdd.apply(this, tokens);
		};
		window.addEventListener("scroll", () => log("WINDOW-SCROLL"), {capture: true, passive: true});
		document.addEventListener(
			"click",
			(ev) => {
				const sw = document.querySelector(".accountSwitcher");
				const t = ev.target as Element | null;
				if (sw && t && !sw.contains(t)) {
					log("OUTSIDE-CLICK", `target=${t.tagName}#${t.id}.${t.className}`);
				}
			},
			{capture: true, passive: true},
		);
	});

	await page.evaluate((uid) => {
		const loading = document.getElementById("loading")!;
		const obs = new MutationObserver(() => {
			if (!loading.classList.contains("doneloading")) {
				obs.disconnect();
				const info = JSON.parse(localStorage.getItem("userinfos")!) as {
					users: Record<string, unknown>;
					removals?: Record<string, {at: number}>;
				};
				delete info.users[uid];
				info.removals = {...info.removals, [uid]: {at: Date.now()}};
				localStorage.setItem("userinfos", JSON.stringify(info));
			}
		});
		obs.observe(loading, {attributes: true, attributeFilter: ["class"]});
	}, otherUid);

	await page.locator("#userinfo").click();
	const profile = page.locator(".profile");
	await expect(profile).toBeVisible();
	await profile.getByRole("button", {name: "Switch accounts"}).click();
	const switcher = page.locator(".accountSwitcher");
	await expect(switcher).toBeVisible();
	await switcher.locator(".switchtable", {hasText: "Other"}).click();

	await expect(page).toHaveURL(/\/login\?/);
	const loginUrl = new URL(page.url());
	expect(loginUrl.pathname).toBe("/login");
	expect(loginUrl.searchParams.get("goback")).toBe(channelPath);
	expect(identifies(mockInstance) - before).toBe(0);
});

test("switcher probe: delayed guild.memberReady landing while switcher is open", async ({
	page,
	mockInstance,
}) => {
	void mockInstance;
	await page.setViewportSize({width: 1280, height: 800});
	await openMockChannel(page);
	await page.evaluate(() => {
		const info = JSON.parse(localStorage.getItem("userinfos")!);
		const current = info.users[info.currentuser];
		const uid = "other@example.test" + current.serverurls.wellknown;
		info.users[uid] = {
			...current,
			email: "other@example.test",
			username: "Other",
			token: "e2e-other-token",
			loggedin: true,
		};
		localStorage.setItem("userinfos", JSON.stringify(info));
	});

	let releaseMember!: () => void;
	const memberHeld = new Promise<void>((r) => {
		releaseMember = r;
	});
	await page.route(
		"**/api/v9/guilds/*/members/*",
		async (route) => {
			await memberHeld;
			await route.fallback();
		},
		{times: 1},
	);

	page.on("console", (msg) => {
		const txt = msg.text();
		if (txt.includes("[TASK301-MEMBER]")) console.log(txt);
	});
	await page.reload();
	await expect(page.locator("#loading")).toHaveClass(/doneloading/, {timeout: 15_000});
	await page.evaluate(() => {
		const dumpOverflow = () => {
			const over: string[] = [];
			for (const el of document.querySelectorAll("*")) {
				const r = el.getBoundingClientRect();
				if (r.height > 0 && r.bottom > window.innerHeight + 1) {
					const cs = getComputedStyle(el);
					over.push(
						`${el.tagName}#${el.id}.${String(el.className).replace(/\s+/g, ".")}[top=${Math.round(r.top)},bot=${Math.round(r.bottom)},h=${Math.round(r.height)},pos=${cs.position},ov=${cs.overflowY}]`,
					);
				}
			}
			return over.slice(0, 12).join(" ; ");
		};
		const log = (tag: string, extra = "") => {
			const de = document.documentElement;
			const act = document.activeElement as Element | null;
			console.log(
				`[TASK301-MEMBER] ${tag} scroll=${window.scrollX},${window.scrollY} doc=${de.scrollWidth}x${de.scrollHeight} inner=${window.innerWidth}x${window.innerHeight} appH=${getComputedStyle(de).getPropertyValue("--app-height")} active=${act?.tagName}#${act?.id}.${act?.className} switcher=${Boolean(document.querySelector(".accountSwitcher"))} ${extra} OVER=[${dumpOverflow()}]`,
			);
		};
		log("after-doneloading");
		const origRemove = Element.prototype.remove;
		Element.prototype.remove = function (this: Element) {
			if (this.classList?.contains("accountSwitcher") || this.classList?.contains("switchtable")) {
				log("REMOVE", `class=${this.className}`);
			}
			return origRemove.call(this);
		};
		window.addEventListener("scroll", () => log("WINDOW-SCROLL"), {capture: true, passive: true});
		(window as unknown as {__log301?: (t: string) => void}).__log301 = log;
	});

	await page.locator("#userinfo").click();
	await page.evaluate(() => (window as unknown as {__log301?: (t: string) => void}).__log301?.("after-userinfo-click"));
	const profile = page.locator(".profile");
	await expect(profile).toBeVisible();
	await page.evaluate(() => (window as unknown as {__log301?: (t: string) => void}).__log301?.("profile-visible"));
	await profile.getByRole("button", {name: "Switch accounts"}).click();
	await page.evaluate(() => (window as unknown as {__log301?: (t: string) => void}).__log301?.("after-switch-click"));
	const switcher = page.locator(".accountSwitcher");
	await expect(switcher).toBeVisible();
	releaseMember();
	await expect(page.locator("#loadingdiv")).not.toHaveClass(/loading/, {timeout: 10_000});
	await page.waitForTimeout(300);
	await page.evaluate(() => (window as unknown as {__log301?: (t: string) => void}).__log301?.("after-release"));
	expect(await switcher.count()).toBe(1);
});
