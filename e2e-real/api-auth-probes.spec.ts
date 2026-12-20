import {
	DESKTOP,
	enableTotp,
	expect,
	gatewayOrigin,
	logIn,
	newAccount,
	openOnlyGuildChannel,
	openSettingsCard,
	rest,
	test,
	wrongTotp,
} from "./fixtures";

test.use(DESKTOP);

function instanceOrigin(): string {
	return gatewayOrigin().replace(/^ws/, "http");
}

async function rawRest(
	method: string,
	path: string,
	body?: unknown,
	token?: string,
): Promise<{status: number; location: string | null; json: Record<string, unknown> | null}> {
	const res = await fetch(`${instanceOrigin()}/api/v9${path}`, {
		method,
		redirect: "manual",
		headers: {
			...(token ? {Authorization: token} : {}),
			...(body === undefined ? {} : {"Content-Type": "application/json"}),
		},
		body: body === undefined ? undefined : JSON.stringify(body),
		signal: AbortSignal.timeout(30_000),
	});
	const text = await res.text();
	let json: Record<string, unknown> | null = null;
	try {
		json = text ? (JSON.parse(text) as Record<string, unknown>) : null;
	} catch {
		json = null;
	}
	return {status: res.status, location: res.headers.get("location"), json};
}

// TASK-2(c): real-server probes for login (no 3xx under rawRest's redirect:"manual") and
// wrong-password/wrong-code shapes on delete, disable, and TOTP-verify endpoints (none redirect,
// none invalidate a live session).
test("REST probes: login and wrong password/code on delete/disable/TOTP never redirect and keep sessions alive", async () => {
	const who = await newAccount("apiprobe");

	// Direct REST probes with redirect:"manual" so any 3xx shows up immediately.
	const badLogin = await rawRest("POST", "/auth/login", {
		login: who.email,
		password: "wrong-password-probe",
	});
	expect(badLogin.status).toBe(400);
	expect(badLogin.location).toBeNull();
	expect(badLogin.json?.errors).toBeTruthy();

	const goodLogin = await rawRest("POST", "/auth/login", {
		login: who.email,
		password: who.password,
	});
	expect(goodLogin.status).toBe(200);
	expect(goodLogin.location).toBeNull();
	expect(typeof goodLogin.json?.token).toBe("string");

	// Trailing slash matches src/webpage/localuser.ts (/users/@me/delete/ and /mfa/totp/enable/).
	const badDelete = await rawRest(
		"POST",
		"/users/@me/delete/",
		{password: "wrong-password-probe"},
		who.token,
	);
	expect(badDelete.status).toBe(400);
	expect(badDelete.location).toBeNull();
	expect(typeof badDelete.json?.message).toBe("string");
	expect(String(badDelete.json?.message).length).toBeGreaterThan(0);

	const badDisable = await rawRest(
		"POST",
		"/users/@me/disable",
		{password: "wrong-password-probe"},
		who.token,
	);
	expect(badDisable.status).toBe(400);
	expect(badDisable.location).toBeNull();
	expect(badDisable.json?.code).toBe(50018);
	expect(typeof badDisable.json?.message).toBe("string");

	const badTotpEnable = await rawRest(
		"POST",
		"/users/@me/mfa/totp/enable/",
		{password: "wrong-password-probe", secret: "JBSWY3DPEHPK3PXP", code: "000000"},
		who.token,
	);
	expect(badTotpEnable.status).toBe(400);
	expect(badTotpEnable.location).toBeNull();
	expect(typeof badTotpEnable.json?.message).toBe("string");

	// Verify TOTP-verify and TOTP-disable wrong-code shapes on an MFA-enabled account.
	const mfaUser = await newAccount("apiprobemfa");
	const secret = await enableTotp(mfaUser);
	const badTotpVerify = await rawRest(
		"POST",
		"/users/@me/mfa/totp",
		{code: wrongTotp(secret)},
		mfaUser.token,
	);
	expect(badTotpVerify.status).toBe(400);
	expect(badTotpVerify.location).toBeNull();
	expect(badTotpVerify.json?.code).toBe(60008);

	const badTotpDisable = await rawRest(
		"POST",
		"/users/@me/mfa/totp/disable",
		{code: wrongTotp(secret)},
		mfaUser.token,
	);
	expect(badTotpDisable.status).toBe(400);
	expect(badTotpDisable.location).toBeNull();
	expect(badTotpDisable.json?.code).toBe(60008);

	// Both sessions remain alive after all wrong-password / wrong-code refusals.
	expect((await rest<{id: string}>(who.token, "GET", "/users/@me")).id).toBe(who.id);
	expect((await rest<{id: string}>(mfaUser.token, "GET", "/users/@me")).id).toBe(mfaUser.id);
});

// TASK-2(c) UI probe: Form.doFetch login with wrong password shows field error (not a
// redirect/network failure), then right password succeeds, then Delete Account with wrong
// password shows the server refusal without logging the session out.
test("Form.doFetch login and wrong-password Delete Account keep the browser session alive", async ({
	page,
}) => {
	const who = await newAccount("apiprobeui");

	await page.addInitScript(() => {
		localStorage.setItem("fermoChangelogVersion", "0");
	});
	await page.route("**/instances.json", (route) =>
		route.fulfill({json: [{name: "Throwaway", description: "e2e", url: instanceOrigin()}]}),
	);
	await page.goto("/");
	await page.getByRole("heading", {name: "Throwaway", exact: true}).click();
	await page.getByText("Already have an account?", {exact: true}).click();

	const loginForm = page.locator(".FormSettings", {
		has: page.getByRole("button", {name: "Login", exact: true}),
	});
	const loginSubmit = loginForm.getByRole("button", {name: "Login", exact: true});
	await expect(loginSubmit).toBeEnabled({timeout: 30_000});
	await loginForm
		.locator(".optionElement", {has: page.getByText("Email:", {exact: true})})
		.locator("input")
		.fill(who.email);
	await loginForm
		.locator(".optionElement", {has: page.getByText("Password:", {exact: true})})
		.locator("input")
		.fill("wrong-password-probe");
	await loginSubmit.click();

	await expect(loginForm.locator(".suberror").first()).toBeVisible({timeout: 15_000});
	await expect(loginForm.locator(".suberror").first()).not.toContainText("offline");

	await loginForm
		.locator(".optionElement", {has: page.getByText("Password:", {exact: true})})
		.locator("input")
		.fill(who.password);
	await loginSubmit.click();
	await expect(page).toHaveURL(/\/channels\/@me$/, {timeout: 30_000});
	await expect(page.locator("#loading")).toHaveClass(/doneloading/, {timeout: 30_000});

	await openSettingsCard(page, "Account deletion");
	const deleteForm = page.locator(".FormSettings", {
		has: page.getByRole("button", {name: "Delete account", exact: true}),
	});
	await deleteForm.locator("input").nth(0).fill("I'm sure yes, now delete");
	await deleteForm.locator("input").nth(1).fill("wrong-password-probe");
	await deleteForm.getByRole("button", {name: "Delete account", exact: true}).click();

	const deleteError = deleteForm.locator(".suberror");
	await expect(deleteError).toBeVisible({timeout: 15_000});
	await expect(deleteError).not.toHaveText("");
	await expect(deleteError).not.toContainText("offline");
	// The account stays on /channels/@me (with Settings still open) and its browser session is intact.
	await expect(page).toHaveURL(/\/channels\/@me(?:#|$)/);
	const browserSession = await page.evaluate(() => {
		const info = JSON.parse(localStorage.getItem("userinfos") ?? "{}") as {
			users?: Record<string, {token?: string; loggedin?: boolean}>;
		};
		const entry = Object.values(info.users ?? {})[0];
		return {token: entry?.token ?? "", loggedin: entry?.loggedin};
	});
	expect(browserSession.loggedin).not.toBe(false);
	expect(browserSession.token).toBeTruthy();
	expect((await rest<{id: string}>(browserSession.token, "GET", "/users/@me")).id).toBe(who.id);
	expect((await rest<{id: string}>(who.token, "GET", "/users/@me")).id).toBe(who.id);
});

// TASK-2(a) end-to-end against the real server: a confirmed 401 on a guild channel routes to
// /login?goback=<current channel>, and signing back in returns to that exact channel.
test("confirmed 401 on a guild channel routes to /login?goback=<channel> and re-login returns there", async ({
	page,
}) => {
	const who = await newAccount("goback401");
	const guild = await rest<{id: string}>(who.token, "POST", "/guilds", {name: "Goback Guild"});
	const channels = await rest<{id: string; type: number; name: string}[]>(
		who.token,
		"GET",
		`/guilds/${guild.id}/channels`,
	);
	const channel = channels.find((c) => c.type === 0)!;

	await logIn(page, who);
	await openOnlyGuildChannel(page, channel.name);

	const channelPath = new URL(page.url()).pathname;
	expect(channelPath).toBe(`/channels/${guild.id}/${channel.id}`);

	// Read the browser session's own token and revoke it out-of-band on the real server.
	const liveToken = await page.evaluate(() => {
		const info = JSON.parse(localStorage.getItem("userinfos") ?? "{}") as {
			users?: Record<string, {token?: string}>;
		};
		return Object.values(info.users ?? {})[0]?.token ?? "";
	});
	expect(liveToken).toBeTruthy();

	// Focus the composer before revoking the token so we never block on `#typebox` if the real
	// server's gateway close or an in-flight request already navigates to `/login?goback=...`.
	await expect(page.locator("#loading")).toHaveClass(/doneloading/, {timeout: 30_000});
	await page.locator("#typebox").click();

	const logoutRes = await rawRest("POST", "/auth/logout", {}, liveToken);
	expect([200, 204]).toContain(logoutRes.status);

	// If the page is still on the channel, trigger a post-auth request on the dead session:
	// real 401 -> /users/@me probe 401 -> /login?goback=...
	if (new URL(page.url()).pathname === channelPath) {
		await page.keyboard.type("dead session message");
		await page.keyboard.press("Enter");
	}

	await expect(page).toHaveURL(/\/login\?/, {timeout: 30_000});
	const loginUrl = new URL(page.url());
	expect(loginUrl.pathname).toBe("/login");
	expect(loginUrl.searchParams.get("goback")).toBe(channelPath);

	// Sign back in on /login?goback=... and confirm the browser lands back on the guild channel.
	const loginForm = page.locator(".FormSettings", {
		has: page.getByRole("button", {name: "Login", exact: true}),
	});
	const loginSubmit = loginForm.getByRole("button", {name: "Login", exact: true});
	await expect(loginSubmit).toBeEnabled({timeout: 30_000});
	await loginForm
		.locator(".optionElement", {has: page.getByText("Email:", {exact: true})})
		.locator("input")
		.fill(who.email);
	await loginForm
		.locator(".optionElement", {has: page.getByText("Password:", {exact: true})})
		.locator("input")
		.fill(who.password);
	await loginSubmit.click();

	await expect(page).toHaveURL(
		new RegExp(channelPath.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$"),
		{timeout: 30_000},
	);
	await expect(page.locator("#loading")).toHaveClass(/doneloading/, {timeout: 30_000});
	await expect(page.locator("#channelname")).toHaveText("#" + channel.name, {timeout: 30_000});
});
