import {
	expect,
	type Browser,
	type BrowserContext,
	type Page,
	type TestInfo,
} from "@playwright/test";
import {CSP_VIOLATIONS, watchCspViolations} from "./cspNet";
import {
	drain,
	loginAndOpenChannel,
	MOCK_GATEWAY_ORIGIN,
	MOCK_INSTANCE_NAME,
	MOCK_INSTANCE_ORIGIN,
	mountMockInstance,
	OFF_PREVIEW_MESSAGE,
	projectContextOptions,
	stubFullLocalStorage,
	test,
	watchOffPreviewNetwork,
} from "./fixtures";

const ACCOUNT_NOT_SAVED_COPY =
	"Signed in for this session only: this browser's storage for Machloket is full, so you'll need to sign in again after a reload.";

test("signing in with localStorage full boots for the session with one dialog, and asks to sign in again after a reload", async ({
	page,
	mockInstance,
}) => {
	void mockInstance;
	const uncaught: string[] = [];
	page.on("pageerror", (error) => uncaught.push(String(error.stack ?? error)));

	await stubFullLocalStorage(page);

	await page.goto("/");

	const instanceHeading = page.getByRole("heading", {name: MOCK_INSTANCE_NAME, exact: true});
	await expect(instanceHeading).toBeVisible();
	await instanceHeading.click();

	await page.getByText("Already have an account?", {exact: true}).click();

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

	await expect(page).toHaveURL(/\/channels\/@me$/);
	await expect(page.locator("#loading")).toHaveClass(/doneloading/, {timeout: 15_000});

	const guildIcon = page.locator("#servers img.servericon").filter({visible: true}).first();
	await expect(guildIcon).toBeVisible();

	await drain(page);
	const dialog = page.locator(".dialogModal");
	await expect(dialog).toHaveCount(1);
	await expect(dialog).toHaveText(ACCOUNT_NOT_SAVED_COPY);

	await page.reload();
	await expect(
		page.locator(".FormSettings", {
			has: page.getByRole("button", {name: "Login", exact: true}),
		}),
	).toBeVisible();
	expect(uncaught).toEqual([]);
});

test("a session-only account the app can't start shows no Dialog, and a reload drops the hand-off and signs out", async ({
	page,
	mockInstance,
}) => {
	// After the reload the app shows the login screen, which looks up the default instance.
	void mockInstance;
	const HANDOFF_KEY = "machloket.sessionAccounts";
	const email = "broken@example.test";
	// Stored accounts are keyed by email + wellknown (Specialuser.uid).
	const uid = email + MOCK_INSTANCE_ORIGIN;
	// A session-only account exists only because localStorage is full.
	await stubFullLocalStorage(page);
	await page.addInitScript(
		([key, id, mail, origin, gateway]) => {
			// Only the first load gets the hand-off, as the login page's redirect would leave it.
			if (sessionStorage.getItem("e2e.seeded")) return;
			sessionStorage.setItem("e2e.seeded", "1");
			sessionStorage.setItem("currentuser", id);
			sessionStorage.setItem(
				key,
				JSON.stringify({
					users: {
						[id]: {
							email: mail,
							token: "tok",
							serverurls: {
								api: origin + "/api/v9",
								cdn: origin,
								gateway,
								wellknown: origin,
							},
							// The account passes the stored-list checks, but its stored user settings
							// aren't an object: the app's account constructor throws on them.
							localuserStore: {user: 5},
						},
					},
					currentuser: id,
				}),
			);
		},
		[HANDOFF_KEY, uid, email, MOCK_INSTANCE_ORIGIN, MOCK_GATEWAY_ORIGIN],
	);

	await page.goto("/channels/@me");
	await expect(page.locator("#load-desc")).toHaveText("Account unable to start");
	// The account never started, so "signed in for this session only" would be untrue.
	await drain(page);
	await expect(page.locator(".dialogModal")).toHaveCount(0);

	await page.reload();
	await expect(
		page.locator(".FormSettings", {
			has: page.getByRole("button", {name: "Login", exact: true}),
		}),
	).toBeVisible();
	await expect.poll(() => readHandoff(page)).toBeNull();
});

test("booting a stored account from a hand-off that also carries a session-only one shows no session-only Dialog", async ({
	page,
	mockInstance,
}) => {
	void mockInstance;
	const HANDOFF_KEY = "machloket.sessionAccounts";
	await loginAndOpenChannel(page);
	await drain(page);
	await expect(page.locator(".dialogModal")).toHaveCount(0);

	// What a navigation leaves when the store refused a second, session-only account: the
	// hand-off lists both, and the account that boots is the stored one.
	await page.evaluate((key) => {
		const info = JSON.parse(localStorage.getItem("userinfos")!);
		const stored = info.users[info.currentuser];
		info.users["sessiononly@example.test" + stored.serverurls.wellknown] = {
			...stored,
			email: "sessiononly@example.test",
		};
		sessionStorage.setItem(key, JSON.stringify(info));
	}, HANDOFF_KEY);
	await stubFullLocalStorage(page);

	await page.goto("/channels/@me");
	await expect(page.locator("#loading")).toHaveClass(/doneloading/, {timeout: 15_000});
	// No tokens sit at rest in sessionStorage after load (closes Duplicate Tab persistence),
	// while pagehide still carries the live session-only account for Back/Forward.
	await expect.poll(() => readHandoff(page)).toBeNull();
	await expect.poll(() => readLiveOverlay(page)).toContain("sessiononly@example.test");
	await drain(page);
	await expect(page.locator(".dialogModal")).toHaveCount(0);
});

// A session-only account rides a hand-off to a page that doesn't boot the app (the login page,
// after the switcher's add-account): the hand-off is what lands there, before any reload.
async function landOnLoginWithHandoff(page: Page): Promise<void> {
	await stubFullLocalStorage(page);
	await page.addInitScript(
		([key, origin, gateway]) => {
			// Only the first load gets the hand-off, as the navigation that carried it would leave it.
			if (sessionStorage.getItem("e2e.seeded")) return;
			sessionStorage.setItem("e2e.seeded", "1");
			const id = "sessiononly@example.test" + origin;
			// A whole account, as the app writes one. These tests read only the stored hand-off;
			// what the next page carries on from memory is pinned in sessionOnlyNavigation.test.ts.
			const account = {
				email: "sessiononly@example.test",
				token: "tok",
				serverurls: {
					api: origin + "/api/v9",
					cdn: origin,
					gateway,
					wellknown: origin,
				},
			};
			sessionStorage.setItem(key, JSON.stringify({users: {[id]: account}, currentuser: id}));
		},
		[HANDOFF_KEY, MOCK_INSTANCE_ORIGIN, MOCK_GATEWAY_ORIGIN],
	);
	await page.goto("/login.html");
	await expect(loginForm(page)).toBeVisible();
}

const HANDOFF_KEY = "machloket.sessionAccounts";
const readHandoff = (page: Page) =>
	page.evaluate((key) => sessionStorage.getItem(key), HANDOFF_KEY);
// Fires pagehide to inspect whether this document still holds an active in-memory account overlay,
// since loadAccountHandoff() leaves sessionStorage empty at rest. Restores the prior sessionStorage
// entries so callers do not mask a missing pagehide on a subsequent navigation. Because it runs the
// real pagehide carry (updating carry state), do not call it between a real pagehide and load.
// Ordering invariant: poll readHandoff before readLiveOverlay after navigation so slow WebKit boots
// finish running /index.js (consuming the handoff) before this helper fires pagehide.
const readLiveOverlay = (page: Page) =>
	page.evaluate((key) => {
		const keys = [key, "machloket.sessionAccountsBase", "machloket.sessionAccountsAt"];
		const prev = keys.map((k) => sessionStorage.getItem(k));
		window.dispatchEvent(new PageTransitionEvent("pagehide", {persisted: false}));
		const value = sessionStorage.getItem(key);
		keys.forEach((k, i) => {
			if (prev[i] === null) sessionStorage.removeItem(k);
			else sessionStorage.setItem(k, prev[i]!);
		});
		return value;
	}, HANDOFF_KEY);
const navigationType = (page: Page) =>
	page.evaluate(
		() => (performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming).type,
	);
const loginForm = (page: Page) =>
	page.locator(".FormSettings", {has: page.getByRole("button", {name: "Login", exact: true})});

test("a reload of the login page drops a session-only account the hand-off carried there", async ({
	page,
	mockInstance,
}) => {
	void mockInstance;
	await landOnLoginWithHandoff(page);
	// Consumed from sessionStorage at rest, while kept alive in memory for the next navigation.
	await expect.poll(() => readHandoff(page)).toBeNull();
	await expect.poll(() => readLiveOverlay(page)).toContain("sessiononly@example.test");

	await page.reload();
	await expect(loginForm(page)).toBeVisible();
	expect(await navigationType(page)).toBe("reload");
	await expect.poll(() => readHandoff(page)).toBeNull();
	await expect.poll(() => readLiveOverlay(page)).toBeNull();
});

const APP_RELOAD_KEY = "machloket.appReload";
const readAppReload = (page: Page) =>
	page.evaluate((key) => sessionStorage.getItem(key), APP_RELOAD_KEY);
const markAppReload = (page: Page, href?: string, ageMs = 0) =>
	page.evaluate(
		({key, h, age}) =>
			sessionStorage.setItem(key, JSON.stringify({href: h ?? location.href, at: Date.now() - age})),
		{
			key: APP_RELOAD_KEY,
			h: href,
			age: ageMs,
		},
	);

test("the app's own reload keeps the hand-off once; the user's next reload drops it", async ({
	page,
	mockInstance,
}) => {
	void mockInstance;
	await landOnLoginWithHandoff(page);

	// What pageNav.reload leaves for the page it reloads.
	await markAppReload(page);
	await page.reload();
	await expect(loginForm(page)).toBeVisible();
	expect(await navigationType(page)).toBe("reload");
	await expect.poll(() => readHandoff(page)).toBeNull();
	await expect.poll(() => readAppReload(page)).toBeNull();
	await expect.poll(() => readLiveOverlay(page)).toContain("sessiononly@example.test");

	await page.reload();
	await expect(loginForm(page)).toBeVisible();
	await expect.poll(() => readHandoff(page)).toBeNull();
	await expect.poll(() => readLiveOverlay(page)).toBeNull();
});

test("a reload marked for another page still drops the hand-off", async ({page, mockInstance}) => {
	void mockInstance;
	await landOnLoginWithHandoff(page);

	await markAppReload(page, `${MOCK_INSTANCE_ORIGIN}/channels/@me`);
	await page.reload();
	await expect(loginForm(page)).toBeVisible();
	await expect.poll(() => readHandoff(page)).toBeNull();
	await expect.poll(() => readLiveOverlay(page)).toBeNull();
});

test("an expired app-reload marker drops the hand-off", async ({page, mockInstance}) => {
	void mockInstance;
	await landOnLoginWithHandoff(page);

	// Well past APP_RELOAD_TTL_MS (settingOverlay.ts; not imported here because that module runs
	// loadAccountHandoff() at import time) so tuning the TTL won't break this e2e check.
	await markAppReload(page, undefined, 10 * 60_000);
	await page.reload();
	await expect(loginForm(page)).toBeVisible();
	expect(await navigationType(page)).toBe("reload");
	await expect.poll(() => readHandoff(page)).toBeNull();
	await expect.poll(() => readAppReload(page)).toBeNull();
	await expect.poll(() => readLiveOverlay(page)).toBeNull();
});

test("an in-app navigation to the page already open keeps the hand-off: it is not a reload", async ({
	page,
	mockInstance,
}) => {
	void mockInstance;
	await landOnLoginWithHandoff(page);

	// Marks this document: the check after the navigation proves a new one loaded, since the
	// first page's own entry also reads "navigate".
	await page.evaluate(() => {
		(window as {e2eFirstDocument?: boolean}).e2eFirstDocument = true;
	});
	// The shape of pageNav.go to the current URL (the switcher's logout lands where it already is).
	await Promise.all([
		page.waitForEvent("framenavigated"),
		page.evaluate(() => {
			window.location.href = window.location.href;
		}),
	]);
	await expect(loginForm(page)).toBeVisible();
	expect(
		await page.evaluate(() => (window as {e2eFirstDocument?: boolean}).e2eFirstDocument),
	).toBeUndefined();
	expect(await navigationType(page)).toBe("navigate");
	await expect.poll(() => readHandoff(page)).toBeNull();
	await expect.poll(() => readLiveOverlay(page)).toContain("sessiononly@example.test");
});

test("TASK-130: Back from /channels/@me keeps a session-only account, Forward returns without a duplicate Dialog, and reload signs out", async ({
	page,
	mockInstance,
}) => {
	void mockInstance;
	const uncaught: string[] = [];
	page.on("pageerror", (error) => uncaught.push(String(error.stack ?? error)));

	await stubFullLocalStorage(page);

	await page.goto("/login.html");
	const form = loginForm(page);
	const submit = form.getByRole("button", {name: "Login", exact: true});
	await expect(submit).toBeEnabled();
	await form
		.locator(".optionElement", {has: page.getByText("Email:", {exact: true})})
		.locator("input")
		.fill("testuser@example.test");
	await form
		.locator(".optionElement", {has: page.getByText("Password:", {exact: true})})
		.locator("input")
		.fill("e2e-mock-password");
	await submit.click();

	await expect(page).toHaveURL(/\/channels\/@me$/);
	await expect(page.locator("#loading")).toHaveClass(/doneloading/, {timeout: 15_000});
	await drain(page);
	await expect(page.locator(".dialogModal")).toHaveCount(1);
	await expect(page.locator(".dialogModal")).toHaveText(ACCOUNT_NOT_SAVED_COPY);

	// Back from /channels/@me to /login.html must keep the live session-only account.
	// Direct.noChannel() pushes a /channels/@me history state on boot, so Back takes two steps.
	await page.goBack();
	await expect(page).toHaveURL(/\/channels\/@me$/);
	await page.goBack();
	await expect(page).toHaveURL(/\/login\.html$/);
	await expect(loginForm(page)).toBeVisible();
	await expect.poll(() => readHandoff(page)).toBeNull();
	await expect.poll(() => readLiveOverlay(page)).toContain("testuser@example.test");

	// Forward back to /channels/@me stays signed in without re-showing the session-only Dialog.
	await page.goForward();
	await expect(page).toHaveURL(/\/channels\/@me$/);
	await expect(page.locator("#loading")).toHaveClass(/doneloading/, {timeout: 15_000});
	await drain(page);
	await expect(page.locator(".dialogModal")).toHaveCount(0);

	// A real reload on /channels/@me still signs out.
	await page.reload();
	await expect(loginForm(page)).toBeVisible();
	await expect.poll(() => readHandoff(page)).toBeNull();
	await expect.poll(() => readLiveOverlay(page)).toBeNull();
	expect(uncaught).toEqual([]);
});

test("TASK-126: plain same-tab links on 404.html and index.html preserve a session-only account", async ({
	page,
	mockInstance,
}) => {
	void mockInstance;
	const uncaught: string[] = [];
	page.on("pageerror", (error) => uncaught.push(String(error.stack ?? error)));

	await stubFullLocalStorage(page);
	await page.goto("/login.html");

	const form = loginForm(page);
	const submit = form.getByRole("button", {name: "Login", exact: true});
	await expect(submit).toBeEnabled();
	await form
		.locator(".optionElement", {has: page.getByText("Email:", {exact: true})})
		.locator("input")
		.fill("testuser@example.test");
	await form
		.locator(".optionElement", {has: page.getByText("Password:", {exact: true})})
		.locator("input")
		.fill("e2e-mock-password");
	await submit.click();

	await expect(page).toHaveURL(/\/channels\/@me$/);
	await expect(page.locator("#loading")).toHaveClass(/doneloading/, {timeout: 15_000});
	await drain(page);
	await expect(page.locator(".dialogModal")).toHaveCount(1);

	// Navigate to 404.html, then follow plain <a href="/"> and <a href="/channels/@me"> links
	// (neither goes through pageNav.go; settingOverlay's pagehide carries the overlay).
	// Poll readHandoff before readLiveOverlay so slow WebKit boots finish running /index.js
	// (which calls loadAccountHandoff() at module load) after a navigation commits.
	await page.goto("/404.html");
	await expect.poll(() => readHandoff(page)).toBeNull();
	await expect.poll(() => readLiveOverlay(page)).toContain("testuser@example.test");

	await page.locator('a[href="/"]').click();
	await expect(page).toHaveURL(/\/$/);
	await expect.poll(() => readHandoff(page)).toBeNull();
	await expect.poll(() => readLiveOverlay(page)).toContain("testuser@example.test");

	await page.locator("#openClient").click();
	await expect(page).toHaveURL(/\/channels\/@me$/);
	await expect(page.locator("#loading")).toHaveClass(/doneloading/, {timeout: 15_000});
	await expect(
		page.locator("#servers img.servericon").filter({visible: true}).first(),
	).toBeVisible();
	await drain(page);
	await expect(page.locator(".dialogModal")).toHaveCount(0);
	await expect.poll(() => readHandoff(page)).toBeNull();
	await expect.poll(() => readLiveOverlay(page)).toContain("testuser@example.test");
	expect(uncaught).toEqual([]);
});

test.describe("TASK-130 bfcache desktop viewport", () => {
	// Desktop width from navigation start so the dock sits in the sidebar without a mid-test
	// resize/scroll that fires Contextmenu's window.scroll closeIfOutside listener.
	test.use({viewport: {width: 1280, height: 800}});

	test("TASK-130: bfcache restore after a reload dropped the hand-off does not resurrect dropped session-only accounts", async ({
		page,
		mockInstance,
	}) => {
		void mockInstance;
		await landOnLoginWithHandoff(page);
		await expect.poll(() => readHandoff(page)).toBeNull();
		await expect.poll(() => readLiveOverlay(page)).toContain("sessiononly@example.test");

		// Playwright launches Chromium with --disable-back-forward-cache by default (observed in the
		// browser launch flags and confirmed by persistedShows === null on goBack()). Simulate the
		// exact bfcache sequence on the live /login.html document (also exercised on webkit-phone;
		// real Chromium bfcache restore is covered under TASK-375 below): another page's reload drops
		// the hand-off from sessionStorage, then the browser restores this document with a persisted
		// pageshow event.
		await page.evaluate((key) => {
			sessionStorage.removeItem(key);
			window.dispatchEvent(new PageTransitionEvent("pageshow", {persisted: true}));
		}, HANDOFF_KEY);
		expect(await readHandoff(page)).toBeNull();

		// Signing in as a new account on the restored page must not carry the dropped
		// sessiononly@example.test record back into sessionStorage.
		const form = loginForm(page);
		const submit = form.getByRole("button", {name: "Login", exact: true});
		await expect(submit).toBeEnabled();
		await form
			.locator(".optionElement", {has: page.getByText("Email:", {exact: true})})
			.locator("input")
			.fill("testuser@example.test");
		await form
			.locator(".optionElement", {has: page.getByText("Password:", {exact: true})})
			.locator("input")
			.fill("e2e-mock-password");
		await submit.click();

		await expect(page).toHaveURL(/\/channels\/@me$/);
		await expect(page.locator("#loading")).toHaveClass(/doneloading/, {timeout: 15_000});
		await drain(page);
		await expect(page.locator(".dialogModal")).toHaveCount(1);
		await page.keyboard.press("Escape");
		await expect(page.locator(".dialogModal")).toHaveCount(0);
		// Verify via the account switcher that only testuser@example.test is present.
		// Open via keyboard ContextMenu on #userinfo so Playwright does not scroll the window and
		// trigger Contextmenu's window.scroll closeIfOutside listener.
		await page.locator("#userinfo").focus();
		await page.keyboard.press("ContextMenu");
		const menu = page.locator(".contextmenu:not(.removeElm)");
		await expect(menu).toBeVisible();
		const switchBtn = menu.getByRole("button", {name: "Switch accounts"});
		await switchBtn.focus();
		await page.keyboard.press("Enter");
		const switcher = page.locator(".accountSwitcher:not(.removeElm)");
		await expect(switcher).toBeVisible();
		const accountRows = switcher.locator(".switchtable", {has: page.locator(".userinfo")});
		await expect(accountRows).toHaveCount(1);
		await expect(switcher.getByRole("group", {name: "sessiononly@example.test"})).toHaveCount(0);
	});
});

test.describe("TASK-131 desktop viewport", () => {
	// Desktop width so #updateIcon in the channel header is visible on /channels/@me.
	test.use({viewport: {width: 1280, height: 800}});

	test("TASK-131: clicking the header update icon reloads and keeps a session-only account signed in once", async ({
		page,
		mockInstance,
	}) => {
		void mockInstance;
		const uncaught: string[] = [];
		page.on("pageerror", (error) => uncaught.push(String(error.stack ?? error)));

		await stubFullLocalStorage(page);
		await page.goto("/login.html");

		const form = loginForm(page);
		const submit = form.getByRole("button", {name: "Login", exact: true});
		await expect(submit).toBeEnabled();
		await form
			.locator(".optionElement", {has: page.getByText("Email:", {exact: true})})
			.locator("input")
			.fill("testuser@example.test");
		await form
			.locator(".optionElement", {has: page.getByText("Password:", {exact: true})})
			.locator("input")
			.fill("e2e-mock-password");
		await submit.click();

		await expect(page).toHaveURL(/\/channels\/@me$/);
		await expect(page.locator("#loading")).toHaveClass(/doneloading/, {timeout: 15_000});
		await expect(
			page.locator("#servers img.servericon").filter({visible: true}).first(),
		).toBeVisible();
		await drain(page);
		await expect(page.locator(".dialogModal")).toHaveCount(1);
		await page.keyboard.press("Escape");
		await expect(page.locator(".dialogModal")).toHaveCount(0);

		await page.evaluate(() => {
			(window as {e2eFirstDocument?: boolean}).e2eFirstDocument = true;
			const icon = document.getElementById("updateIcon");
			if (icon) icon.hidden = false;
		});

		await Promise.all([
			page.waitForEvent("framenavigated", (frame) => frame === page.mainFrame()),
			page.locator("#updateIcon").click(),
		]);

		await expect(page).toHaveURL(/\/channels\/@me$/);
		await expect(page.locator("#loading")).toHaveClass(/doneloading/, {timeout: 15_000});
		expect(
			await page.evaluate(() => (window as {e2eFirstDocument?: boolean}).e2eFirstDocument),
		).toBeUndefined();
		expect(await navigationType(page)).toBe("reload");
		await expect(
			page.locator("#servers img.servericon").filter({visible: true}).first(),
		).toBeVisible();
		await drain(page);
		await expect(page.locator(".dialogModal")).toHaveCount(0);
		await expect.poll(() => readHandoff(page)).toBeNull();
		await expect.poll(() => readLiveOverlay(page)).toContain("testuser@example.test");

		// A subsequent user-initiated reload (no app reload marker) still signs the account out.
		await page.reload();
		await expect(loginForm(page)).toBeVisible();
		expect(uncaught).toEqual([]);
	});
});

type BfcacheWindow = Window & {
	__bfcacheDoc?: string;
	__bfcachePersisted?: boolean[];
};

async function withBfcachePage(
	browser: Browser,
	testInfo: TestInfo,
	run: (page: Page) => Promise<void>,
): Promise<void> {
	// Default chromium_headless_shell disables bfcache (BackForwardCacheDisabledForDelegate),
	// so launch full Chromium with --disable-back-forward-cache removed.
	const bfBrowser = await browser.browserType().launch({
		channel: "chromium",
		ignoreDefaultArgs: ["--disable-back-forward-cache"],
		args: ["--enable-features=BackForwardCache"],
	});
	let bfContext: BrowserContext | undefined;
	try {
		bfContext = await bfBrowser.newContext({
			...projectContextOptions(testInfo.project.use),
			viewport: {width: 1280, height: 800},
		});
		const escaped = await watchOffPreviewNetwork(bfContext);
		const violations = await watchCspViolations(bfContext);
		const bfPage = await bfContext.newPage();
		const handle = await mountMockInstance(bfPage);
		const uncaught: string[] = [];
		bfPage.on("pageerror", (error) => uncaught.push(String(error.stack ?? error)));
		let runError: unknown;
		let hasRunError = false;
		try {
			await run(bfPage);
		} catch (error) {
			runError = error;
			hasRunError = true;
		}
		if (!hasRunError) {
			expect(escaped, OFF_PREVIEW_MESSAGE).toEqual([]);
			expect(handle.unmocked, "same-origin requests the mock doesn't answer").toEqual([]);
			expect(handle.contract.wrong, "mock answers the server never sends").toEqual([]);
			expect(violations, CSP_VIOLATIONS).toEqual([]);
			expect(uncaught).toEqual([]);
		} else {
			throw runError;
		}
	} finally {
		try {
			await bfContext?.close();
		} finally {
			await bfBrowser.close();
		}
	}
}

async function markBfcacheProbe(page: Page, doc: string): Promise<void> {
	await page.evaluate((name) => {
		const w = window as BfcacheWindow;
		w.__bfcacheDoc = name;
		w.__bfcachePersisted = [];
		window.addEventListener("pageshow", (event) => {
			w.__bfcachePersisted?.push(event.persisted);
		});
	}, doc);
}

const readBfcacheProbe = (page: Page) =>
	page.evaluate(() => {
		const w = window as BfcacheWindow;
		return {doc: w.__bfcacheDoc, persisted: w.__bfcachePersisted};
	});

test.describe("TASK-375 real Chromium bfcache", () => {
	test.beforeEach(({browserName}) => {
		test.skip(
			browserName !== "chromium",
			"Chromium BackForwardCache launch flags apply to Chromium only",
		);
	});

	test("TASK-375: real bfcache restore keeps a live session-only account when another page did not drop the hand-off", async ({
		browser,
	}, testInfo) => {
		await withBfcachePage(browser, testInfo, async (bfPage) => {
			await landOnLoginWithHandoff(bfPage);
			await expect(
				loginForm(bfPage).getByRole("button", {name: "Login", exact: true}),
			).toBeEnabled();
			await expect.poll(() => readHandoff(bfPage)).toBeNull();
			await expect.poll(() => readLiveOverlay(bfPage)).toContain("sessiononly@example.test");

			await markBfcacheProbe(bfPage, "login");
			await bfPage.goto("/404.html");
			await expect.poll(() => readHandoff(bfPage)).toBeNull();
			await expect.poll(() => readLiveOverlay(bfPage)).toContain("sessiononly@example.test");

			// Real bfcache restore fires persisted pageshow without firing load.
			await bfPage.goBack({waitUntil: "commit"});
			await expect(bfPage).toHaveURL(/\/login\.html$/);
			await expect.poll(() => readBfcacheProbe(bfPage)).toEqual({doc: "login", persisted: [true]});
			// Wait until /404.html's late pagehide carry has been adopted into memory AND all
			// three hand-off keys are cleared from sessionStorage.
			await expect
				.poll(async () => ({
					handoffKeys: await bfPage.evaluate(() => [
						sessionStorage.getItem("machloket.sessionAccounts"),
						sessionStorage.getItem("machloket.sessionAccountsBase"),
						sessionStorage.getItem("machloket.sessionAccountsAt"),
					]),
					overlay: await readLiveOverlay(bfPage),
				}))
				.toEqual({
					handoffKeys: [null, null, null],
					overlay: expect.stringContaining("sessiononly@example.test"),
				});
			await drain(bfPage);
			expect(await readHandoff(bfPage)).toBeNull();
		});
	});

	test("TASK-375: real bfcache restore after a reload dropped the hand-off does not resurrect dropped session-only accounts", async ({
		browser,
	}, testInfo) => {
		await withBfcachePage(browser, testInfo, async (bfPage) => {
			await landOnLoginWithHandoff(bfPage);
			await expect(
				loginForm(bfPage).getByRole("button", {name: "Login", exact: true}),
			).toBeEnabled();
			await expect.poll(() => readHandoff(bfPage)).toBeNull();
			await expect.poll(() => readLiveOverlay(bfPage)).toContain("sessiononly@example.test");

			await markBfcacheProbe(bfPage, "login");
			await bfPage.goto("/404.html");
			await expect.poll(() => readHandoff(bfPage)).toBeNull();
			await expect.poll(() => readLiveOverlay(bfPage)).toContain("sessiononly@example.test");

			await bfPage.reload();
			expect(await navigationType(bfPage)).toBe("reload");
			await expect.poll(() => readHandoff(bfPage)).toBeNull();
			await expect.poll(() => readLiveOverlay(bfPage)).toBeNull();

			await bfPage.goBack({waitUntil: "commit"});
			await expect(bfPage).toHaveURL(/\/login\.html$/);
			await expect.poll(() => readBfcacheProbe(bfPage)).toEqual({doc: "login", persisted: [true]});
			await drain(bfPage);
			await expect.poll(() => readHandoff(bfPage)).toBeNull();
			await expect.poll(() => readLiveOverlay(bfPage)).toBeNull();

			// Signing in as a new account on the restored page must show the session-only Dialog
			// once (notifiedThisSession reset) and must not carry sessiononly@example.test back.
			const form = loginForm(bfPage);
			const submit = form.getByRole("button", {name: "Login", exact: true});
			await expect(submit).toBeEnabled();
			await form
				.locator(".optionElement", {has: bfPage.getByText("Email:", {exact: true})})
				.locator("input")
				.fill("testuser@example.test");
			await form
				.locator(".optionElement", {has: bfPage.getByText("Password:", {exact: true})})
				.locator("input")
				.fill("e2e-mock-password");
			await submit.click();

			await expect(bfPage).toHaveURL(/\/channels\/@me$/);
			await expect(bfPage.locator("#loading")).toHaveClass(/doneloading/, {timeout: 15_000});
			await drain(bfPage);
			await expect(bfPage.locator(".dialogModal")).toHaveCount(1);
			await bfPage.keyboard.press("Escape");
			await expect(bfPage.locator(".dialogModal")).toHaveCount(0);

			await bfPage.locator("#userinfo").focus();
			await bfPage.keyboard.press("ContextMenu");
			const menu = bfPage.locator(".contextmenu:not(.removeElm)");
			await expect(menu).toBeVisible();
			const switchBtn = menu.getByRole("button", {name: "Switch accounts"});
			await switchBtn.focus();
			await bfPage.keyboard.press("Enter");
			const switcher = bfPage.locator(".accountSwitcher:not(.removeElm)");
			await expect(switcher).toBeVisible();
			const accountRows = switcher.locator(".switchtable", {has: bfPage.locator(".userinfo")});
			await expect(accountRows).toHaveCount(1);
			await expect(switcher.getByRole("group", {name: "sessiononly@example.test"})).toHaveCount(0);
		});
	});
});
