import type {Page} from "@playwright/test";
import {COOKIE_ORIGIN} from "./cookieOrigin";
import {
	closeSettings,
	codePrompt,
	DESKTOP,
	enableTotp,
	enableTotpInSettings,
	expect,
	expectLoggedIn,
	logIn,
	newAccount,
	openOnlyGuildChannel,
	rest,
	test,
	type RealAccount,
} from "./fixtures";

// TASK-151 (docs/design/token-storage.md): cookie sessions where the server's own rules decide.
// The instance lists only COOKIE_ORIGIN as a client origin, so these specs get cookie sessions
// and the rest of the tier, on localhost, keeps header tokens.
test.use({...DESKTOP, baseURL: COOKIE_ORIGIN});

const AUTH_COOKIE = "__Host-machloket_auth";

interface StoredAccount {
	email: string;
	token?: string;
	auth_mode?: string;
	loggedin?: boolean;
	serverurls: {authCookie?: boolean};
}

async function storedAccounts(page: Page): Promise<StoredAccount[]> {
	return page.evaluate(() =>
		Object.values(JSON.parse(localStorage.getItem("userinfos") ?? "{}").users ?? {}),
	) as Promise<StoredAccount[]>;
}

/** The session cookie's value, or undefined when the browser holds none. */
async function sessionCookie(page: Page): Promise<string | undefined> {
	return (await page.context().cookies()).find((c) => c.name === AUTH_COOKIE)?.value;
}

/** What the server says to this session cookie, sent the way the browser would. */
async function cookieStatus(value: string): Promise<number> {
	const res = await fetch(`http://127.0.0.1:${process.env.MACHLOKET_E2E_PORT}/api/v9/users/@me`, {
		headers: {Cookie: `${AUTH_COOKIE}=${value}`, Origin: COOKIE_ORIGIN},
		signal: AbortSignal.timeout(30_000),
	});
	return res.status;
}

/** The page's one account is a cookie session: an httpOnly cookie, and no token in storage. */
async function expectCookieSession(page: Page): Promise<string> {
	const users = await storedAccounts(page);
	expect(users).toHaveLength(1);
	expect(users[0].auth_mode).toBe("cookie");
	expect(users[0]).not.toHaveProperty("token");
	const cookie = (await page.context().cookies()).find((c) => c.name === AUTH_COOKIE);
	expect(cookie).toMatchObject({httpOnly: true, secure: true, sameSite: "Strict"});
	expect(await cookieStatus(cookie!.value)).toBe(200);
	return cookie!.value;
}

/** Collects the IDENTIFY payloads the page sends from here on. */
function identifies(page: Page): Record<string, unknown>[] {
	const sent: Record<string, unknown>[] = [];
	page.on("websocket", (ws) =>
		ws.on("framesent", ({payload}) => {
			if (typeof payload !== "string") return;
			const frame = JSON.parse(payload);
			if (frame.op === 2) sent.push(frame.d);
		}),
	);
	return sent;
}

/** Collects the requests that can start a session from here on, each with the opt-in it carried.
 * A page start turns a token login into a cookie session by itself (migrateToCookieSession), so
 * only these tell a cookie login from a token login that was exchanged one page later. */
function sessionRequests(page: Page): string[] {
	const made: string[] = [];
	page.on("request", (req) => {
		const {pathname} = new URL(req.url());
		const step = /\/auth\/(login|mfa\/\w+|session-cookie)$/.exec(pathname)?.[1];
		if (step) made.push(`${step} asks for: ${req.headers()["x-machloket-auth"] ?? "token"}`);
	});
	return made;
}

async function newGuildChannel(who: RealAccount): Promise<{id: string; name: string}> {
	const guild = await rest<{id: string}>(who.token, "POST", "/guilds", {name: "Cookie Guild"});
	const channels = await rest<{id: string; type: number; name: string}[]>(
		who.token,
		"GET",
		`/guilds/${guild.id}/channels`,
	);
	return channels.find((c) => c.type === 0)!;
}

/** Sends a message from the page and checks the server took it as this account's. */
async function sendMessage(page: Page, who: RealAccount, channelName: string): Promise<void> {
	await openOnlyGuildChannel(page, channelName);
	await page.locator("#typebox").click();
	await page.keyboard.type("sent by cookie");
	const answered = page.waitForResponse(
		(res) =>
			res.request().method() === "POST" && /\/messages\/?$/.test(new URL(res.url()).pathname),
	);
	await page.keyboard.press("Enter");
	const answer = await answered;
	expect(answer.status()).toBe(200);
	expect(await answer.json()).toMatchObject({content: "sent by cookie", author: {id: who.id}});
	expect(answer.request().headers()).not.toHaveProperty("authorization");
}

async function logOut(page: Page, username: string): Promise<void> {
	await page.locator("#userinfo").click({button: "right"});
	await page.locator(".contextmenu").getByText("Switch accounts", {exact: false}).click();
	await page
		.locator(".accountSwitcher .switchtable", {hasText: username})
		.locator(".logoutButton")
		.click();
}

test("a login becomes a cookie session that connects, sends a message and survives a reload", async ({
	page,
}) => {
	const who = await newAccount("cookielogin");
	const channel = await newGuildChannel(who);
	const sent = identifies(page);
	const requests = sessionRequests(page);

	await logIn(page, who);
	await expect(page.locator("#username")).toHaveText(who.username);
	await expectCookieSession(page);
	expect(requests).toEqual(["login asks for: cookie"]);
	expect(sent).toHaveLength(1);
	expect(sent[0]).not.toHaveProperty("token");

	await sendMessage(page, who, channel.name);

	await page.goto("/channels/@me");
	await expectLoggedIn(page);
	await expect(page.locator("#username")).toHaveText(who.username);
	await expectCookieSession(page);
	expect(sent).toHaveLength(2);
	expect(sent[1]).not.toHaveProperty("token");
	expect(requests).toHaveLength(1);
});

test("a login that needs a second factor becomes a cookie session", async ({page}) => {
	const who = await newAccount("cookiemfa");
	const secret = await enableTotp(who);
	const requests = sessionRequests(page);
	await logIn(page, who, {totpSecret: secret});
	await expect(codePrompt(page)).toHaveCount(0);
	await expect(page.locator("#username")).toHaveText(who.username);
	await expectCookieSession(page);
	expect(requests).toEqual(["login asks for: cookie", "mfa/totp asks for: cookie"]);
});

// The server replaces the caller's session when a factor changes; for a cookie session the new
// one arrives as a new cookie, and nothing in the page may fall back to a token.
test("turning on 2FA rotates the cookie and the session stays usable", async ({page}) => {
	const who = await newAccount("cookierotate");
	const channel = await newGuildChannel(who);
	await logIn(page, who);
	const before = await expectCookieSession(page);

	await enableTotpInSettings(page, who);

	// The codes show once the page has taken the server's answer.
	await page.getByRole("button", {name: "I've saved them", exact: true}).click();
	const after = await expectCookieSession(page);
	expect(after).not.toBe(before);
	expect(await cookieStatus(before)).toBe(401);

	// The page that turned it on goes on with the new cookie, and so does the next start.
	await closeSettings(page);
	await sendMessage(page, who, channel.name);

	await page.goto("/channels/@me");
	await expectLoggedIn(page);
	await expect(page.locator("#username")).toHaveText(who.username);
	await expectCookieSession(page);
});

test("a token login from before cookie sessions moves into the cookie, and its token dies", async ({
	page,
}) => {
	const who = await newAccount("cookiemigrate");
	// The instance as it was before it offered cookie sessions.
	const discovery = "**/policies/instance/domains";
	await page.route(discovery, async (route) => {
		const response = await route.fetch();
		const {authCookie: _, ...json} = await response.json();
		await route.fulfill({response, json});
	});
	await logIn(page, who);
	const [header] = await storedAccounts(page);
	expect(header.auth_mode).toBeUndefined();
	expect(header.token).toBeTruthy();
	expect(await sessionCookie(page)).toBeUndefined();

	// The first start after the change only learns of it; the next one moves the session.
	await page.unroute(discovery);
	await page.goto("/channels/@me");
	await expectLoggedIn(page);
	await expect
		.poll(async () => (await storedAccounts(page))[0].serverurls.authCookie, {timeout: 30_000})
		.toBe(true);
	expect((await storedAccounts(page))[0].token).toBe(header.token);
	const sent = identifies(page);
	const requests = sessionRequests(page);
	await page.goto("/channels/@me");
	await expectLoggedIn(page);

	await expect(page.locator("#username")).toHaveText(who.username);
	await expectCookieSession(page);
	expect(requests).toEqual(["session-cookie asks for: cookie"]);
	expect(sent).toHaveLength(1);
	expect(sent[0]).not.toHaveProperty("token");
	await expect(rest(header.token!, "GET", "/users/@me")).rejects.toThrow(/: 401 /);
});

test("logging out ends the cookie session on the server and clears the cookie", async ({page}) => {
	const who = await newAccount("cookielogout");
	await logIn(page, who);
	const cookie = await expectCookieSession(page);

	await logOut(page, who.username);

	await expect(page).toHaveURL(/\/login/, {timeout: 30_000});
	expect(await storedAccounts(page)).toEqual([]);
	await expect.poll(() => sessionCookie(page), {timeout: 30_000}).toBeUndefined();
	expect(await cookieStatus(cookie)).toBe(401);
});

/** Logs in, then has the server end that session while the app isn't open. */
async function endedSession(page: Page, prefix: string): Promise<void> {
	const who = await newAccount(prefix);
	await logIn(page, who);
	const cookie = await expectCookieSession(page);

	// Leave the app first, so the next start is what meets the dead session.
	await page.goto("about:blank");
	// A password change elsewhere ends every other session.
	await rest(who.token, "PATCH", "/users/@me", {
		password: who.password,
		new_password: `${who.password}2`,
	});
	expect(await cookieStatus(cookie)).toBe(401);
}

async function expectLoggedOut(page: Page): Promise<void> {
	await expect(page).toHaveURL(/\/login/, {timeout: 30_000});
	const [stored] = await storedAccounts(page);
	expect(stored.loggedin).toBe(false);
	expect(stored.auth_mode).toBeUndefined();
	expect(stored.token).toBeUndefined();
}

test("a cookie session the server has ended goes to the login page at the next start", async ({
	page,
}) => {
	await endedSession(page, "cookiedead");
	await page.goto("/channels/@me");
	await expectLoggedOut(page);
});

// Any REST 401 ends the account, and at a start those come first. Without them, only the
// gateway's refusal is left to find the dead session.
test("the gateway refusing an ended cookie session is enough to reach the login page", async ({
	page,
}) => {
	await endedSession(page, "cookiegateway");

	const closes: number[] = [];
	page.on("console", (msg) => {
		const code = /^WebSocket closed with code (\d+)$/.exec(msg.text())?.[1];
		if (code) closes.push(Number(code));
	});
	let dropped = 0;
	await page.route("**/api/**", async (route) => {
		const response = await route.fetch();
		if (response.status() === 401 && closes.length === 0) {
			dropped++;
			await route.abort();
		} else {
			await route.fulfill({response});
		}
	});
	await page.goto("/channels/@me");
	await expectLoggedOut(page);
	expect(dropped).toBeGreaterThan(0);
	expect(closes[0]).toBe(4004);
	await page.unrouteAll({behavior: "ignoreErrors"});
});

test("a second account on the instance uses a token, and its logout leaves the cookie session alone", async ({
	page,
}) => {
	const first = await newAccount("cookiefirst");
	const second = await newAccount("cookiesecond");
	await logIn(page, first);
	const cookie = await expectCookieSession(page);

	// The host has one cookie, so the client neither asks for a second nor exchanges the token.
	const requests = sessionRequests(page);
	await logIn(page, second);
	await expect(page.locator("#username")).toHaveText(second.username);
	expect(requests).toEqual(["login asks for: token"]);
	const users = await storedAccounts(page);
	expect(users).toHaveLength(2);
	const stored = (email: string) => users.find((u) => u.email === email)!;
	expect(stored(first.email).auth_mode).toBe("cookie");
	expect(stored(second.email).auth_mode).toBeUndefined();
	const token = stored(second.email).token!;
	expect((await rest<{id: string}>(token, "GET", "/users/@me")).id).toBe(second.id);
	expect(await sessionCookie(page)).toBe(cookie);

	await logOut(page, second.username);
	// The page starts again as the account that is left.
	await expect(page.locator("#username")).toHaveText(first.username, {timeout: 30_000});
	await expectLoggedIn(page);
	expect((await storedAccounts(page)).map((u) => u.email)).toEqual([first.email]);
	await expect(rest(token, "GET", "/users/@me")).rejects.toThrow(/: 401 /);
	expect(await sessionCookie(page)).toBe(cookie);
	expect(await cookieStatus(cookie)).toBe(200);
});
