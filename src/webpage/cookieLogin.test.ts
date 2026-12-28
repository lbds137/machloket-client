import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {addInstance, recordRequests, withoutWebLocks} from "./test/setup";
import type {Specialuser as SpecialuserT} from "./utils/utils";

// Cookie sessions (TASK-149, docs/design/token-storage.md): discovery's authCookie, the opt-in
// on login, register and both MFA steps, the token-less account, logout and the pending logout.
// Same bootstrap order as the other suites: localuser first.
const {Localuser} = await import("./localuser");
const {Options, Captcha, InstancePicker} = await import("./settings");
const {
	getapiurls,
	getBulkUsers,
	keepAuthCookie,
	Specialuser,
	runPendingLogouts,
	adduser,
	PENDING_LOGOUT_MAX_ATTEMPTS,
	PENDING_LOGOUT_MAX_AGE_MS,
} = await import("./utils/utils");
const {cookieModeHosts} = await import("./utils/accountHeaders");
const {makeLogin} = await import("./login");
const {makeRegister} = await import("./register");
const {I18n} = await import("./i18n");

const saved = localStorage.getItem("userinfos");
const defaultPickerDebounceMs = InstancePicker.debounceMs;
beforeEach(() => {
	InstancePicker.debounceMs = 0;
	localStorage.removeItem("instanceinfo");
	localStorage.setItem("userinfos", JSON.stringify({currentuser: null, users: {}}));
});
afterEach(() => {
	InstancePicker.debounceMs = defaultPickerDebounceMs;
	if (saved === null) localStorage.removeItem("userinfos");
	else localStorage.setItem("userinfos", saved);
	document.querySelectorAll("dialog, .background").forEach((e) => e.remove());
	Captcha.hcaptcha = undefined;
});

/** The loaded hCaptcha widget (its script never runs here), shaped as captchaCancel.test.ts's:
 * the answer lands in children[1]'s second child. */
function fakeWidget() {
	const widget = document.createElement("div");
	const frame = document.createElement("div");
	frame.append(document.createElement("iframe"), document.createElement("textarea"));
	widget.append(document.createElement("span"), frame);
	return widget;
}

function stored() {
	return JSON.parse(localStorage.getItem("userinfos")!) as {
		currentuser: string | null;
		users: Record<string, any>;
		pendingLogouts?: Record<string, {api: string; attempts: number; since: number} | string>;
	};
}

function urlsFor(origin: string) {
	return {
		api: origin + "/api/v9",
		cdn: origin,
		gateway: origin.replace(/^http/, "ws"),
		wellknown: origin,
	};
}

/** Stores an account on `origin` straight into userinfos and returns it. */
function storeAccount(
	origin: string,
	email: string,
	mode: "cookie" | "header",
	loggedin = true,
	authCookie = true,
) {
	const u = new Specialuser({
		serverurls: {...urlsFor(origin), authCookie},
		email,
		...(mode === "cookie" ? {auth_mode: "cookie"} : {token: "tok-" + email}),
		loggedin,
	});
	const info = stored();
	info.users[u.uid] = u.toJSON();
	localStorage.setItem("userinfos", JSON.stringify(info));
	return u;
}

/** The newest match: earlier tests leave their dialogs in the document. */
function newest<T extends Element>(selector: string) {
	const all = document.querySelectorAll<T>(selector);
	return all[all.length - 1];
}

async function pickInstance(value: string) {
	const input = newest<HTMLInputElement>('input[list="instances"]');
	input.value = value;
	input.dispatchEvent(new Event("input"));
	await vi.waitUntil(
		() => JSON.parse(localStorage.getItem("instanceinfo") ?? "null")?.api === value + "/api/v9",
		{timeout: 2000},
	);
}

function json(body: unknown, status = 200) {
	return new Response(JSON.stringify(body), {
		status,
		headers: {"Content-Type": "application/json"},
	});
}

describe("discovery's authCookie", () => {
	it("is kept on the instance's urls when discovery offers cookie sessions", async () => {
		addInstance("http://offers.test", 0, {authCookie: true});
		const urls = await getapiurls("http://offers.test", {discoverAuthCookie: true});
		expect(urls?.authCookie).toBe(true);
		expect(cookieModeHosts.has("offers.test")).toBe(true);
	});

	it("is false when discovery answers without it", async () => {
		addInstance("http://stock.test", 0);
		const urls = await getapiurls("http://stock.test", {discoverAuthCookie: true});
		expect(urls?.authCookie).toBe(false);
		expect(cookieModeHosts.has("stock.test")).toBe(false);
	});

	it("is left out when discovery doesn't answer, so a refresh keeps the stored flag", async () => {
		addInstance("http://silent.test", 0);
		recordRequests(
			"http://silent.test/api/v9/policies/instance/domains",
			() => new Response("nope", {status: 502}),
		);
		const urls = await getapiurls("http://silent.test", {discoverAuthCookie: true});
		expect(urls).not.toBeNull();
		expect(urls && "authCookie" in urls).toBe(false);
	});

	it("is skipped by default when the caller doesn't opt into cookie discovery (TASK-161)", async () => {
		addInstance("http://nodiscover.test", 0, {authCookie: true});
		const domainsReqs = recordRequests(
			"http://nodiscover.test/api/v9/policies/instance/domains",
			() => json({authCookie: true}),
		);
		cookieModeHosts.delete("nodiscover.test");

		const urls = await getapiurls("http://nodiscover.test");

		expect(urls?.api).toBe("http://nodiscover.test/api/v9");
		expect(domainsReqs).toHaveLength(0);
		expect(urls && "authCookie" in urls).toBe(false);
		expect(cookieModeHosts.has("nodiscover.test")).toBe(false);
	});

	it("keys cookieModeHosts by hostname across ports for cookie accounts and pending logouts (TASK-160)", async () => {
		cookieModeHosts.delete("port-slot.test");
		cookieModeHosts.delete("port-slot.test:3001");
		const cookieOrigin = "http://port-slot.test:3001";
		const headerOrigin = "http://port-slot.test:3002";
		storeAccount(cookieOrigin, "c@x", "cookie");
		// authCookie: false so only the :3001 cookie account can populate cookieModeHosts.
		storeAccount(headerOrigin, "h@x", "header", true, false);
		getBulkUsers();

		expect(cookieModeHosts.has("port-slot.test")).toBe(true);
		expect(cookieModeHosts.has("port-slot.test:3001")).toBe(false);
		const reqs = recordRequests(headerOrigin + "/api/v9/channels/1");
		await fetch(headerOrigin + "/api/v9/channels/1", {headers: {Authorization: "tok-h@x"}});
		expect(reqs).toHaveLength(1);
		expect(reqs[0].credentials).not.toBe("include");

		// Same for a pending logout on :3001 alongside a header account on :3002.
		cookieModeHosts.delete("pend-port.test");
		cookieModeHosts.delete("pend-port.test:3001");
		const pendHeaderOrigin = "http://pend-port.test:3002";
		// authCookie: false so only the :3001 pendingLogout entry can populate cookieModeHosts.
		storeAccount(pendHeaderOrigin, "ph@x", "header", true, false);
		const info = stored();
		info.pendingLogouts = {"pend-port.test:3001": "http://pend-port.test:3001/api/v9"};
		localStorage.setItem("userinfos", JSON.stringify(info));
		getBulkUsers();

		expect(cookieModeHosts.has("pend-port.test")).toBe(true);
		expect(cookieModeHosts.has("pend-port.test:3001")).toBe(false);
		const pendReqs = recordRequests(pendHeaderOrigin + "/api/v9/channels/2");
		await fetch(pendHeaderOrigin + "/api/v9/channels/2", {headers: {Authorization: "tok-ph@x"}});
		expect(pendReqs).toHaveLength(1);
		expect(pendReqs[0].credentials).not.toBe("include");

		// Discovery on a port-qualified URL also keys cookieModeHosts by hostname.
		cookieModeHosts.delete("disc-port.test");
		cookieModeHosts.delete("disc-port.test:3001");
		addInstance("http://disc-port.test:3001", 0, {authCookie: true});
		const discUrls = await getapiurls("http://disc-port.test:3001", {discoverAuthCookie: true});
		expect(discUrls?.authCookie).toBe(true);
		expect(cookieModeHosts.has("disc-port.test")).toBe(true);
		expect(cookieModeHosts.has("disc-port.test:3001")).toBe(false);

		// syncApiHostCaches (both constructed getBulkUsers and raw-record syncApiHostCachesAfterMove)
		// keys cookieModeHosts by hostname (shared.test, not shared.test:3001).
		cookieModeHosts.delete("shared.test");
		cookieModeHosts.delete("shared.test:3001");
		const moved = storeAccount("http://before-shared.test", "shared@x", "header", true, false);
		expect(
			moved.adoptMovedInstanceUrls({
				...urlsFor("http://shared.test:3001"),
				authCookie: true,
			}),
		).toBe(true);
		expect(cookieModeHosts.has("shared.test")).toBe(true);
		expect(cookieModeHosts.has("shared.test:3001")).toBe(false);
	});

	it("keepAuthCookie keeps the stored flag when discovery didn't answer, and takes a fresh one", () => {
		const base: import("./utils/utils").InstanceUrls = urlsFor("http://k.test");
		expect(keepAuthCookie({...base}, {...base, authCookie: true}).authCookie).toBe(true);
		expect(
			keepAuthCookie({...base, authCookie: false}, {...base, authCookie: true}).authCookie,
		).toBe(false);
	});
});

describe("login's cookie opt-in", () => {
	it("asks for a cookie session when discovery offers one, and stores the account without a token", async () => {
		addInstance("http://cookie-login.test", 0, {authCookie: true});
		const logins = recordRequests("http://cookie-login.test/api/v9/auth/login", () =>
			json({auth_mode: "cookie", user_id: "1"}),
		);
		const loggedIn = new Promise<SpecialuserT>((res) => makeLogin(false, "", res));
		await pickInstance("http://cookie-login.test");
		newest<HTMLInputElement>('input[name="login"], input').value = "c@x";
		newest<HTMLButtonElement>("button.createAccount").click();
		const user = await loggedIn;

		expect(logins).toHaveLength(1);
		expect(logins[0].headers.get("X-Machloket-Auth")).toBe("cookie");
		expect(logins[0].headers.get("X-Machloket-CSRF")).toBe("1");
		expect(logins[0].credentials).toBe("include");
		expect(user.authMode).toBe("cookie");
		expect(user.token).toBeUndefined();
		const record = stored().users[user.uid];
		expect(record.auth_mode).toBe("cookie");
		expect("token" in record).toBe(false);
	});

	it("doesn't opt in when discovery doesn't offer cookie sessions", async () => {
		addInstance("http://plain-login.test", 0);
		const logins = recordRequests("http://plain-login.test/api/v9/auth/login", () =>
			json({token: "plain-token"}),
		);
		const loggedIn = new Promise<SpecialuserT>((res) => makeLogin(false, "", res));
		await pickInstance("http://plain-login.test");
		newest<HTMLButtonElement>("button.createAccount").click();
		const user = await loggedIn;

		expect(logins[0].headers.get("X-Machloket-Auth")).toBeNull();
		expect(logins[0].headers.get("X-Machloket-CSRF")).toBeNull();
		expect(user.token).toBe("plain-token");
		expect(user.authMode).toBeUndefined();
	});

	it("doesn't opt in while a logged-in cookie account exists on that host", async () => {
		addInstance("http://taken.test", 0, {authCookie: true});
		storeAccount("http://taken.test", "first@x", "cookie");
		const logins = recordRequests("http://taken.test/api/v9/auth/login", () =>
			json({token: "second-token"}),
		);
		const loggedIn = new Promise<SpecialuserT>((res) => makeLogin(false, "", res));
		await pickInstance("http://taken.test");
		newest<HTMLButtonElement>("button.createAccount").click();
		const user = await loggedIn;

		expect(logins[0].headers.get("X-Machloket-Auth")).toBeNull();
		expect(user.token).toBe("second-token");
	});

	it("opts in again once the host's cookie account is logged out", async () => {
		addInstance("http://freed.test", 0, {authCookie: true});
		storeAccount("http://freed.test", "old@x", "cookie", false);
		const logins = recordRequests("http://freed.test/api/v9/auth/login", () =>
			json({auth_mode: "cookie"}),
		);
		const loggedIn = new Promise<SpecialuserT>((res) => makeLogin(false, "", res));
		await pickInstance("http://freed.test");
		newest<HTMLButtonElement>("button.createAccount").click();
		await loggedIn;

		expect(logins[0].headers.get("X-Machloket-Auth")).toBe("cookie");
	});

	it("stores a header account when the server ignores the opt-in and answers a token", async () => {
		addInstance("http://ignored.test", 0, {authCookie: true});
		recordRequests("http://ignored.test/api/v9/auth/login", () => json({token: "body-token"}));
		const loggedIn = new Promise<SpecialuserT>((res) => makeLogin(false, "", res));
		await pickInstance("http://ignored.test");
		newest<HTMLButtonElement>("button.createAccount").click();
		const user = await loggedIn;

		expect(user.token).toBe("body-token");
		expect(user.authMode).toBeUndefined();
	});

	it("sends the opt-in on the TOTP step of a login that asked for a second factor", async () => {
		addInstance("http://mfa.test", 0, {authCookie: true});
		recordRequests("http://mfa.test/api/v9/auth/login", () =>
			json({ticket: "tk", mfa: true, totp: true}),
		);
		const steps = recordRequests("http://mfa.test/api/v9/auth/mfa/totp", () =>
			json({auth_mode: "cookie"}),
		);
		const addForm = vi.spyOn(Options.prototype, "addForm");
		const loggedIn = new Promise<SpecialuserT>((res) => makeLogin(false, "", res));
		await pickInstance("http://mfa.test");
		newest<HTMLButtonElement>("button.createAccount").click();
		await vi.waitUntil(() =>
			addForm.mock.calls.some((c) =>
				(c[2] as {fetchURL?: string})?.fetchURL?.endsWith("/mfa/totp"),
			),
		);
		const codeForm = addForm.mock.results.at(-1)!.value as {submit(): Promise<void>};
		await codeForm.submit();
		const user = await loggedIn;
		addForm.mockRestore();

		expect(steps).toHaveLength(1);
		expect(steps[0].headers.get("X-Machloket-Auth")).toBe("cookie");
		expect(steps[0].headers.get("X-Machloket-CSRF")).toBe("1");
		expect(steps[0].credentials).toBe("include");
		expect(user.authMode).toBe("cookie");
	});

	it("sends the opt-in on the WebAuthn step of a login that asked for a security key", async () => {
		addInstance("http://mfa-key.test", 0, {authCookie: true});
		const challenge = JSON.stringify({
			publicKey: {challenge: "abc=", allowCredentials: [{id: "id=", type: "public-key"}]},
		});
		recordRequests("http://mfa-key.test/api/v9/auth/login", () =>
			json({ticket: "tk-key", mfa: true, webauthn: challenge}),
		);
		const steps = recordRequests("http://mfa-key.test/api/v9/auth/mfa/webauthn", () =>
			json({auth_mode: "cookie"}),
		);
		const realKey = globalThis.PublicKeyCredential;
		Object.assign(globalThis, {
			PublicKeyCredential: {parseRequestOptionsFromJSON: (options: unknown) => options},
		});
		const buffer = () => new Uint8Array([1, 2]).buffer;
		const getKey = vi.spyOn(navigator.credentials, "get").mockResolvedValue({
			rawId: buffer(),
			response: {authenticatorData: buffer(), clientDataJSON: buffer(), signature: buffer()},
		} as never);

		try {
			const loggedIn = new Promise<SpecialuserT>((res) => makeLogin(false, "", res));
			await pickInstance("http://mfa-key.test");
			newest<HTMLButtonElement>("button.createAccount").click();
			const user = await loggedIn;

			expect(steps).toHaveLength(1);
			expect(steps[0].headers.get("X-Machloket-Auth")).toBe("cookie");
			expect(steps[0].headers.get("X-Machloket-CSRF")).toBe("1");
			expect(steps[0].credentials).toBe("include");
			expect(user.authMode).toBe("cookie");
			expect(user.token).toBeUndefined();
		} finally {
			Object.assign(globalThis, {PublicKeyCredential: realKey});
			getKey.mockRestore();
		}
	});

	it("waits for the host's pending logout before it asks for a cookie", async () => {
		addInstance("http://waits.test", 0, {authCookie: true});
		const info = stored();
		info.pendingLogouts = {"waits.test": "http://waits.test/api/v9"};
		localStorage.setItem("userinfos", JSON.stringify(info));
		const order: string[] = [];
		let releaseLogout!: () => void;
		const logoutHeld = new Promise<void>((r) => (releaseLogout = r));
		recordRequests("http://waits.test/api/v9/auth/logout", async () => {
			order.push("logout sent");
			await logoutHeld;
			order.push("logout answered");
			return new Response(null, {status: 204});
		});
		recordRequests("http://waits.test/api/v9/auth/login", () => {
			order.push("login sent");
			return json({auth_mode: "cookie"});
		});
		const retry = runPendingLogouts();
		const loggedIn = new Promise<SpecialuserT>((res) => makeLogin(false, "", res));
		await pickInstance("http://waits.test");
		newest<HTMLButtonElement>("button.createAccount").click();
		await vi.waitUntil(() => order.includes("logout sent"));
		releaseLogout();
		await retry;
		await loggedIn;

		expect(order).toEqual(["logout sent", "logout answered", "login sent"]);
	});

	function pendingOn(host: string) {
		const info = stored();
		info.pendingLogouts = {...info.pendingLogouts, [host]: "http://" + host + "/api/v9"};
		localStorage.setItem("userinfos", JSON.stringify(info));
	}

	it("a retry that starts while a cookie login is out leaves the pending logout alone", async () => {
		// Another tab's start, in effect: the login's Set-Cookie may already have landed, and a
		// logout by cookie would end the session the login is starting.
		addInstance("http://inflight.test", 0, {authCookie: true});
		pendingOn("inflight.test");
		const logouts = recordRequests("http://inflight.test/api/v9/auth/logout");
		let answerLogin!: () => void;
		const loginHeld = new Promise<void>((r) => (answerLogin = r));
		const logins = recordRequests("http://inflight.test/api/v9/auth/login", async () => {
			await loginHeld;
			return json({auth_mode: "cookie"});
		});
		const loggedIn = new Promise<SpecialuserT>((res) => makeLogin(false, "", res));
		await pickInstance("http://inflight.test");
		newest<HTMLButtonElement>("button.createAccount").click();
		await vi.waitUntil(() => logins.length === 1);
		await runPendingLogouts();

		expect(logouts).toHaveLength(0);
		expect(stored().pendingLogouts?.["inflight.test"]).toBe("http://inflight.test/api/v9");
		answerLogin();
		await loggedIn;
	});

	it("a second cookie login on the hostname while one is out goes by token", async () => {
		// The browser keeps one cookie per hostname: two cookie logins' answers could land in
		// either order and leave a stored account that isn't the cookie's.
		addInstance("http://twice.test", 0, {authCookie: true});
		let answerFirst!: () => void;
		const firstHeld = new Promise<void>((r) => (answerFirst = r));
		const logins = recordRequests("http://twice.test/api/v9/auth/login", async () => {
			if (logins.length === 1) {
				await firstHeld;
				return json({auth_mode: "cookie"});
			}
			return json({token: "second-token"});
		});
		const first = new Promise<SpecialuserT>((res) => makeLogin(false, "", res));
		await pickInstance("http://twice.test");
		newest<HTMLButtonElement>("button.createAccount").click();
		await vi.waitUntil(() => logins.length === 1);
		const second = new Promise<SpecialuserT>((res) => makeLogin(false, "", res));
		// pickInstance waits for the pick to be saved; cleared so it waits for this form's.
		localStorage.removeItem("instanceinfo");
		await pickInstance("http://twice.test");
		newest<HTMLButtonElement>("button.createAccount").click();
		// Recorded at the instance's login URL, so the second form had its instance resolved.
		await vi.waitUntil(() => logins.length === 2, {timeout: 3000});

		expect(logins[0].headers.get("X-Machloket-Auth")).toBe("cookie");
		expect(logins[1].headers.get("X-Machloket-Auth")).toBeNull();
		expect(logins[1].headers.get("X-Machloket-CSRF")).toBeNull();
		expect((await second).token).toBe("second-token");
		answerFirst();
		await first;
	});

	it("a refused cookie login stops holding the retry off", async () => {
		addInstance("http://refused.test", 0, {authCookie: true});
		pendingOn("refused.test");
		const logouts = recordRequests("http://refused.test/api/v9/auth/logout");
		const logins = recordRequests("http://refused.test/api/v9/auth/login", () =>
			json({message: "nope"}, 500),
		);
		makeLogin(false, "", () => {});
		await pickInstance("http://refused.test");
		newest<HTMLButtonElement>("button.createAccount").click();
		await vi.waitUntil(() => logins.length === 1);
		// The hold ends when the submit settles; until then each retry leaves the entry.
		await vi.waitUntil(
			async () => {
				await runPendingLogouts();
				return logouts.length === 1;
			},
			{timeout: 3000},
		);

		expect(stored().pendingLogouts?.["refused.test"]).toBeUndefined();
	});

	it("without Web Locks a login goes by token: there are no guards across tabs", async () => {
		addInstance("http://nolocks-login.test", 0, {authCookie: true});
		const logins = recordRequests("http://nolocks-login.test/api/v9/auth/login", () =>
			json({token: "nolocks-token"}),
		);
		const user = await withoutWebLocks(async () => {
			const loggedIn = new Promise<SpecialuserT>((res) => makeLogin(false, "", res));
			await pickInstance("http://nolocks-login.test");
			newest<HTMLButtonElement>("button.createAccount").click();
			// Awaited inside: the opt-in reads navigator.locks during the async submit.
			return loggedIn;
		});

		expect(logins).toHaveLength(1);
		expect(logins[0].headers.get("X-Machloket-Auth")).toBeNull();
		expect(logins[0].headers.get("X-Machloket-CSRF")).toBeNull();
		expect(user.token).toBe("nolocks-token");
		// With the locks back the same instance opts in: the stub held the cookie off, not the
		// instance's discovery.
		const again = new Promise<SpecialuserT>((res) => makeLogin(false, "", res));
		localStorage.removeItem("instanceinfo");
		await pickInstance("http://nolocks-login.test");
		newest<HTMLButtonElement>("button.createAccount").click();
		await again;
		expect(logins[1].headers.get("X-Machloket-Auth")).toBe("cookie");
	});

	/** Whether a cookie login on `slot` holds its lock. Lock names are origin-wide and test
	 * files run at once on one origin, so each test below has a hostname of its own. */
	async function loginHeld(slot: string) {
		const {held = []} = await navigator.locks.query();
		return held.some((lock) => lock.name === "machloket-cookie-login:" + slot);
	}

	it("a captcha on a login form that leaves the page ends the submit and its hold", async () => {
		addInstance("http://captcha-hold.test", 0, {authCookie: true});
		const logins = recordRequests("http://captcha-hold.test/api/v9/auth/login", () =>
			json({captcha_sitekey: "site", captcha_service: "hcaptcha"}, 400),
		);
		Captcha.hcaptcha = fakeWidget();
		makeLogin(false, "", () => {});
		await pickInstance("http://captcha-hold.test");
		newest<HTMLButtonElement>("button.createAccount").click();
		await vi.waitUntil(() => Captcha.hcaptcha!.isConnected, {timeout: 3000});
		expect(await loginHeld("captcha-hold.test")).toBe(true);
		// "No account?": the login dialog goes and the register form opens in its place.
		const toRegister = [...document.querySelectorAll("a")].filter(
			(a) => a.textContent === I18n.htmlPages.noAccount(),
		);
		toRegister.at(-1)!.click();

		await expect.poll(() => loginHeld("captcha-hold.test"), {timeout: 3000}).toBe(false);
		expect(logins).toHaveLength(1);
	});

	it("a re-submit while the first waits on a second factor closes that prompt and ends its hold", async () => {
		addInstance("http://resubmit-hold.test", 0, {authCookie: true});
		const logins = recordRequests("http://resubmit-hold.test/api/v9/auth/login", () =>
			logins.length === 1
				? json({ticket: "tk", mfa: true, totp: true})
				: json({message: "nope"}, 400),
		);
		const addForm = vi.spyOn(Options.prototype, "addForm");
		makeLogin(false, "", () => {});
		await pickInstance("http://resubmit-hold.test");
		const loginButton = newest<HTMLButtonElement>("button.createAccount");
		loginButton.click();
		await vi.waitUntil(() =>
			addForm.mock.calls.some((c) =>
				(c[2] as {fetchURL?: string})?.fetchURL?.endsWith("/mfa/totp"),
			),
		);
		addForm.mockRestore();
		const codePrompt = newest<HTMLElement>(".background");
		expect(await loginHeld("resubmit-hold.test")).toBe(true);
		loginButton.click();
		await vi.waitUntil(() => logins.length === 2, {timeout: 3000});

		await expect.poll(() => codePrompt.isConnected, {timeout: 3000}).toBe(false);
		await expect.poll(() => loginHeld("resubmit-hold.test"), {timeout: 3000}).toBe(false);
	});

	it("a later form's captcha taking the shared widget ends the first form's submit and its hold", async () => {
		addInstance("http://adopted-a.test", 0, {authCookie: true});
		addInstance("http://adopted-b.test", 0, {authCookie: true});
		const captcha = () => json({captcha_sitekey: "site", captcha_service: "hcaptcha"}, 400);
		const loginsA = recordRequests("http://adopted-a.test/api/v9/auth/login", captcha);
		// The widget's answer isn't reset here, so B answers a captcha once: a second would loop.
		const loginsB = recordRequests("http://adopted-b.test/api/v9/auth/login", () =>
			loginsB.length === 1 ? captcha() : json({message: "nope"}, 400),
		);
		Captcha.hcaptcha = fakeWidget();
		makeLogin(false, "", () => {});
		await pickInstance("http://adopted-a.test");
		newest<HTMLButtonElement>("button.createAccount").click();
		await vi.waitUntil(() => Captcha.hcaptcha!.isConnected, {timeout: 3000});
		const firstDialog = Captcha.hcaptcha!.closest(".background")!;
		expect(await loginHeld("adopted-a.test")).toBe(true);
		// A second login form, still beside the first, gets a captcha of its own.
		makeLogin(false, "", () => {});
		localStorage.removeItem("instanceinfo");
		await pickInstance("http://adopted-b.test");
		newest<HTMLButtonElement>("button.createAccount").click();
		await vi.waitUntil(() => loginsB.length === 1, {timeout: 3000});
		await vi.waitUntil(() => !firstDialog.contains(Captcha.hcaptcha!), {timeout: 3000});

		expect(firstDialog.isConnected).toBe(true);
		await expect.poll(() => loginHeld("adopted-a.test"), {timeout: 3000}).toBe(false);
		// Solved in the second form: the answer goes out once, from that form only.
		(Captcha.hcaptcha!.children[1].children[1] as HTMLTextAreaElement).value = "solved";
		await vi.waitUntil(() => loginsB.length === 2, {timeout: 3000});
		expect((loginsB[1].body as {captcha_key?: string}).captcha_key).toBe("solved");
		expect(loginsA).toHaveLength(1);
	});

	it("a re-submit while the first submit's code is on the wire lets that code's answer land", async () => {
		addInstance("http://code-wire.test", 0, {authCookie: true});
		const logins = recordRequests("http://code-wire.test/api/v9/auth/login", () =>
			logins.length === 1
				? json({ticket: "tk", mfa: true, totp: true})
				: json({message: "nope"}, 400),
		);
		let answerCode!: () => void;
		const codeHeld = new Promise<void>((r) => (answerCode = r));
		const codes = recordRequests("http://code-wire.test/api/v9/auth/mfa/totp", async () => {
			await codeHeld;
			return json({auth_mode: "cookie", user_id: "7"});
		});
		const addForm = vi.spyOn(Options.prototype, "addForm");
		const loggedIn = new Promise<SpecialuserT>((res) => makeLogin(false, "", res));
		await pickInstance("http://code-wire.test");
		const loginButton = newest<HTMLButtonElement>("button.createAccount");
		loginButton.click();
		await vi.waitUntil(() =>
			addForm.mock.calls.some((c) =>
				(c[2] as {fetchURL?: string})?.fetchURL?.endsWith("/mfa/totp"),
			),
		);
		const codeForm = addForm.mock.results.at(-1)!.value as {submit(): Promise<void>};
		addForm.mockRestore();
		const codePrompt = newest<HTMLElement>(".background");
		void codeForm.submit();
		await vi.waitUntil(() => codes.length === 1);
		loginButton.click();
		await vi.waitUntil(() => logins.length === 2, {timeout: 3000});
		await expect.poll(() => codePrompt.isConnected, {timeout: 3000}).toBe(false);

		// The code's answer may start the session: the hold stays until it lands.
		expect(await loginHeld("code-wire.test")).toBe(true);
		answerCode();
		const user = await loggedIn;
		expect(user.authMode).toBe("cookie");
		await expect.poll(() => loginHeld("code-wire.test"), {timeout: 3000}).toBe(false);
	});

	it("a re-submit while a security-key prompt is pending aborts it, skips fallback prompts, and releases its hold", async () => {
		addInstance("http://key-abort.test", 0, {authCookie: true});
		const challenge = JSON.stringify({
			publicKey: {challenge: "abc=", allowCredentials: [{id: "id=", type: "public-key"}]},
		});
		const logins = recordRequests("http://key-abort.test/api/v9/auth/login", () =>
			logins.length === 1
				? json({ticket: "tk-key", mfa: true, webauthn: challenge, totp: true, backup: true})
				: json({message: "nope"}, 400),
		);
		const webauthnSteps = recordRequests("http://key-abort.test/api/v9/auth/mfa/webauthn");
		const totpSteps = recordRequests("http://key-abort.test/api/v9/auth/mfa/totp");
		const realKey = globalThis.PublicKeyCredential;
		Object.assign(globalThis, {
			PublicKeyCredential: {parseRequestOptionsFromJSON: (options: unknown) => options},
		});
		let observedSignal: AbortSignal | undefined;
		const getKey = vi.spyOn(navigator.credentials, "get").mockImplementation(((
			opts?: CredentialRequestOptions,
		) => {
			observedSignal = opts?.signal;
			return new Promise((_, reject) => {
				opts?.signal?.addEventListener(
					"abort",
					() => reject(new DOMException("aborted", "AbortError")),
					{once: true},
				);
			});
		}) as typeof navigator.credentials.get);

		const addForm = vi.spyOn(Options.prototype, "addForm");
		try {
			makeLogin(false, "", () => {});
			await pickInstance("http://key-abort.test");
			const loginButton = newest<HTMLButtonElement>("button.createAccount");
			loginButton.click();
			await vi.waitUntil(() => observedSignal !== undefined, {timeout: 3000});
			expect(observedSignal!.aborted).toBe(false);
			expect(await loginHeld("key-abort.test")).toBe(true);

			loginButton.click();
			await vi.waitUntil(() => logins.length === 2, {timeout: 3000});

			expect(observedSignal!.aborted).toBe(true);
			await expect.poll(() => loginHeld("key-abort.test"), {timeout: 3000}).toBe(false);
			expect(
				addForm.mock.calls.some((c) =>
					(c[2] as {fetchURL?: string})?.fetchURL?.endsWith("/mfa/totp"),
				),
			).toBe(false);
			expect(webauthnSteps).toHaveLength(0);
			expect(totpSteps).toHaveLength(0);
		} finally {
			addForm.mockRestore();
			Object.assign(globalThis, {PublicKeyCredential: realKey});
			getKey.mockRestore();
		}
	});

	function totpFormCount(addForm: {mock: {calls: unknown[][]}}) {
		return addForm.mock.calls.filter((c) =>
			(c[2] as {fetchURL?: string})?.fetchURL?.endsWith("/mfa/totp"),
		).length;
	}

	async function startFirstCodeLogin(
		origin: string,
		addForm: {mock: {calls: unknown[][]; results: {value: unknown}[]}},
		codes: {length: number},
		users: SpecialuserT[],
		initialEmail?: string,
	) {
		makeLogin(false, "", (u) => void users.push(u));
		await pickInstance(origin);
		const loginForm = addForm.mock.results[0].value as {
			idle(): Promise<void>;
			names: Map<string, {value: string}>;
		};
		if (initialEmail !== undefined) {
			loginForm.names.get("login")!.value = initialEmail;
		}
		const loginButton = newest<HTMLButtonElement>("button.createAccount");
		loginButton.click();
		await vi.waitUntil(() => totpFormCount(addForm) >= 1, {timeout: 3000});
		const codeForm1 = addForm.mock.results.at(-1)!.value as {submit(): Promise<void>};
		const codePrompt1 = newest<HTMLElement>(".background");
		void codeForm1.submit();
		await vi.waitUntil(() => codes.length === 1, {timeout: 3000});
		return {loginForm, loginButton, codePrompt1};
	}

	it("a superseded login whose 2FA code succeeds late closes the re-submit's open 2FA prompt", async () => {
		addInstance("http://late-close.test", 0, {authCookie: true});
		const logins = recordRequests("http://late-close.test/api/v9/auth/login", () =>
			json({ticket: logins.length === 1 ? "tk1" : "tk2", mfa: true, totp: true}),
		);
		let answerCode!: () => void;
		const codeHeld = new Promise<void>((r) => (answerCode = r));
		const codes = recordRequests("http://late-close.test/api/v9/auth/mfa/totp", async () => {
			await codeHeld;
			return json({auth_mode: "cookie", user_id: "7"});
		});
		const addForm = vi.spyOn(Options.prototype, "addForm");
		const users: SpecialuserT[] = [];
		try {
			const {loginForm, loginButton, codePrompt1} = await startFirstCodeLogin(
				"http://late-close.test",
				addForm,
				codes,
				users,
			);
			const totpBefore = totpFormCount(addForm);
			loginButton.click();
			await vi.waitUntil(() => logins.length === 2, {timeout: 3000});
			expect(logins[1].headers.get("X-Machloket-Auth")).toBeNull();
			await vi.waitUntil(() => totpFormCount(addForm) > totpBefore, {timeout: 3000});
			const codePrompt2 = newest<HTMLElement>(".background");
			expect(codePrompt2).not.toBe(codePrompt1);
			expect(codePrompt2.isConnected).toBe(true);

			answerCode();
			await vi.waitUntil(() => users.length === 1, {timeout: 3000});
			await expect.poll(() => codePrompt2.isConnected, {timeout: 3000}).toBe(false);
			await loginForm.idle();

			expect(users).toHaveLength(1);
			expect(users[0].authMode).toBe("cookie");
			expect(await loginHeld("late-close.test")).toBe(false);
		} finally {
			answerCode();
			addForm.mockRestore();
		}
	});

	it("a re-submit's login answer arriving after a late 2FA success never opens a second 2FA prompt", async () => {
		addInstance("http://late-no-open.test", 0, {authCookie: true});
		let answerResubmit!: () => void;
		const resubmitHeld = new Promise<void>((r) => (answerResubmit = r));
		const logins = recordRequests("http://late-no-open.test/api/v9/auth/login", async () => {
			if (logins.length === 1) return json({ticket: "tk1", mfa: true, totp: true});
			await resubmitHeld;
			return json({ticket: "tk2", mfa: true, totp: true});
		});
		let answerCode!: () => void;
		const codeHeld = new Promise<void>((r) => (answerCode = r));
		const codes = recordRequests("http://late-no-open.test/api/v9/auth/mfa/totp", async () => {
			await codeHeld;
			return json({auth_mode: "cookie", user_id: "7"});
		});
		const addForm = vi.spyOn(Options.prototype, "addForm");
		const users: SpecialuserT[] = [];
		try {
			const {loginForm, loginButton} = await startFirstCodeLogin(
				"http://late-no-open.test",
				addForm,
				codes,
				users,
			);
			loginButton.click();
			await vi.waitUntil(() => logins.length === 2, {timeout: 3000});
			const totpAfterFirst = totpFormCount(addForm);

			// First code succeeds while re-submit's /auth/login is still on the wire.
			answerCode();
			await vi.waitUntil(() => users.length === 1, {timeout: 3000});
			answerResubmit();
			await loginForm.idle();

			expect(totpFormCount(addForm)).toBe(totpAfterFirst);
			expect(users).toHaveLength(1);
			expect(users[0].authMode).toBe("cookie");
			expect(await loginHeld("late-no-open.test")).toBe(false);
		} finally {
			answerCode();
			answerResubmit();
			addForm.mockRestore();
		}
	});

	it("a re-submit's late token answer after a late 2FA cookie success does not log in twice or replace the cookie", async () => {
		addInstance("http://late-token.test", 0, {authCookie: true});
		let answerResubmit!: () => void;
		const resubmitHeld = new Promise<void>((r) => (answerResubmit = r));
		const logins = recordRequests("http://late-token.test/api/v9/auth/login", async () => {
			if (logins.length === 1) return json({ticket: "tk1", mfa: true, totp: true});
			await resubmitHeld;
			return json({token: "late-header-tok"});
		});
		let answerCode!: () => void;
		const codeHeld = new Promise<void>((r) => (answerCode = r));
		const codes = recordRequests("http://late-token.test/api/v9/auth/mfa/totp", async () => {
			await codeHeld;
			return json({auth_mode: "cookie", user_id: "7"});
		});
		const addForm = vi.spyOn(Options.prototype, "addForm");
		const users: SpecialuserT[] = [];
		try {
			const {loginForm, loginButton} = await startFirstCodeLogin(
				"http://late-token.test",
				addForm,
				codes,
				users,
			);
			loginButton.click();
			await vi.waitUntil(() => logins.length === 2, {timeout: 3000});
			expect(logins[1].headers.get("X-Machloket-Auth")).toBeNull();

			answerCode();
			await vi.waitUntil(() => users.length === 1, {timeout: 3000});
			answerResubmit();
			await loginForm.idle();

			expect(users).toHaveLength(1);
			const saved = stored().users[users[0].uid];
			expect(saved.auth_mode).toBe("cookie");
			expect(saved.token).toBeUndefined();
			expect(stored().pendingLogouts?.["late-token.test"]).toBeUndefined();
		} finally {
			answerCode();
			answerResubmit();
			addForm.mockRestore();
		}
	});

	it("a re-submit's late error after a late 2FA success does not show an error popup", async () => {
		addInstance("http://late-err.test", 0, {authCookie: true});
		let answerResubmit!: () => void;
		const resubmitHeld = new Promise<void>((r) => (answerResubmit = r));
		const logins = recordRequests("http://late-err.test/api/v9/auth/login", async () => {
			if (logins.length === 1) return json({ticket: "tk1", mfa: true, totp: true});
			await resubmitHeld;
			return json({}, 503);
		});
		let answerCode!: () => void;
		const codeHeld = new Promise<void>((r) => (answerCode = r));
		const codes = recordRequests("http://late-err.test/api/v9/auth/mfa/totp", async () => {
			await codeHeld;
			return json({auth_mode: "cookie", user_id: "7"});
		});
		const addForm = vi.spyOn(Options.prototype, "addForm");
		const users: SpecialuserT[] = [];
		try {
			const {loginForm, loginButton} = await startFirstCodeLogin(
				"http://late-err.test",
				addForm,
				codes,
				users,
			);
			loginButton.click();
			await vi.waitUntil(() => logins.length === 2, {timeout: 3000});

			answerCode();
			await vi.waitUntil(() => users.length === 1, {timeout: 3000});
			answerResubmit();
			await loginForm.idle();

			expect(document.body.textContent).not.toContain(I18n.requestFailed("503"));
		} finally {
			answerCode();
			answerResubmit();
			addForm.mockRestore();
		}
	});

	it("a superseded 2FA code that fails leaves the re-submit's 2FA prompt open to complete login", async () => {
		addInstance("http://late-fail.test", 0, {authCookie: true});
		const logins = recordRequests("http://late-fail.test/api/v9/auth/login", () =>
			json({ticket: logins.length === 1 ? "tk1" : "tk2", mfa: true, totp: true}),
		);
		let answerCode1!: () => void;
		const code1Held = new Promise<void>((r) => (answerCode1 = r));
		const codes = recordRequests("http://late-fail.test/api/v9/auth/mfa/totp", async () => {
			if (codes.length === 1) {
				await code1Held;
				return json({message: "Invalid two-factor code"}, 400);
			}
			return json({token: "second-tok"});
		});
		const addForm = vi.spyOn(Options.prototype, "addForm");
		const users: SpecialuserT[] = [];
		try {
			const {loginForm, loginButton} = await startFirstCodeLogin(
				"http://late-fail.test",
				addForm,
				codes,
				users,
			);
			const totpBefore = totpFormCount(addForm);
			loginButton.click();
			await vi.waitUntil(() => logins.length === 2, {timeout: 3000});
			await vi.waitUntil(() => totpFormCount(addForm) > totpBefore, {timeout: 3000});
			const codeForm2 = addForm.mock.results.at(-1)!.value as {submit(): Promise<void>};
			const codePrompt2 = newest<HTMLElement>(".background");

			// First code fails: its hold releases, and the re-submit's 2FA prompt stays open.
			answerCode1();
			await expect.poll(() => loginHeld("late-fail.test"), {timeout: 3000}).toBe(false);
			expect(codePrompt2.isConnected).toBe(true);
			expect(users).toHaveLength(0);

			await codeForm2.submit();
			await loginForm.idle();
			expect(users).toHaveLength(1);
			expect(users[0].token).toBe("second-tok");
		} finally {
			answerCode1();
			addForm.mockRestore();
		}
	});

	it("when the re-submit's token login wins first, a late cookie 2FA answer records a pending logout instead of replacing the live account", async () => {
		addInstance("http://late-cookie-wins.test", 0, {authCookie: true});
		const logins = recordRequests("http://late-cookie-wins.test/api/v9/auth/login", () =>
			logins.length === 1
				? json({ticket: "tk1", mfa: true, totp: true})
				: json({token: "fast-header-tok"}),
		);
		let answerCode!: () => void;
		const codeHeld = new Promise<void>((r) => (answerCode = r));
		const codes = recordRequests("http://late-cookie-wins.test/api/v9/auth/mfa/totp", async () => {
			await codeHeld;
			return json({auth_mode: "cookie", user_id: "7"});
		});
		const logouts = recordRequests("http://late-cookie-wins.test/api/v9/auth/logout");
		const addForm = vi.spyOn(Options.prototype, "addForm");
		const users: SpecialuserT[] = [];
		try {
			const {loginForm, loginButton} = await startFirstCodeLogin(
				"http://late-cookie-wins.test",
				addForm,
				codes,
				users,
			);

			// Re-submit returns a token directly before the first 2FA code resolves.
			loginButton.click();
			await vi.waitUntil(() => users.length === 1, {timeout: 3000});
			expect(users[0].token).toBe("fast-header-tok");
			const liveGen = stored().users[users[0].uid].login_gen;
			expect(await loginHeld("late-cookie-wins.test")).toBe(true);

			// Now the first cookie 2FA code lands: keep the live token account and its login_gen
			// intact, and record a pending logout so the unused cookie is ended at the next start.
			answerCode();
			await loginForm.idle();

			expect(users).toHaveLength(1);
			const saved = stored().users[users[0].uid];
			expect(saved.token).toBe("fast-header-tok");
			expect(saved.auth_mode).toBeUndefined();
			expect(saved.login_gen).toBe(liveGen);
			expect(stored().pendingLogouts?.["late-cookie-wins.test"]).toEqual({
				api: "http://late-cookie-wins.test/api/v9",
				attempts: 0,
				since: expect.any(Number),
			});
			expect(await loginHeld("late-cookie-wins.test")).toBe(false);

			await runPendingLogouts();
			expect(logouts).toHaveLength(1);
			expect(stored().pendingLogouts?.["late-cookie-wins.test"]).toBeUndefined();
		} finally {
			answerCode();
			addForm.mockRestore();
		}
	});

	it("attributes a late login to the email it submitted, even if the input was edited before it resolved", async () => {
		addInstance("http://late-email.test", 0, {authCookie: true});
		const logins = recordRequests("http://late-email.test/api/v9/auth/login", () =>
			logins.length === 1
				? json({ticket: "tk1", mfa: true, totp: true})
				: json({message: "nope"}, 400),
		);
		let answerCode!: () => void;
		const codeHeld = new Promise<void>((r) => (answerCode = r));
		const codes = recordRequests("http://late-email.test/api/v9/auth/mfa/totp", async () => {
			await codeHeld;
			return json({auth_mode: "cookie", user_id: "7"});
		});
		const addForm = vi.spyOn(Options.prototype, "addForm");
		const users: SpecialuserT[] = [];
		try {
			const {loginForm, loginButton} = await startFirstCodeLogin(
				"http://late-email.test",
				addForm,
				codes,
				users,
				"first@example.test",
			);
			// Edit the email field before re-submitting; the first submit's code then succeeds.
			loginForm.names.get("login")!.value = "edited@example.test";
			loginButton.click();
			await vi.waitUntil(() => logins.length === 2, {timeout: 3000});

			answerCode();
			await vi.waitUntil(() => users.length === 1, {timeout: 3000});
			await loginForm.idle();

			expect(users[0].email).toBe("first@example.test");
			expect(users[0].username).toBe("first@example.test");
		} finally {
			answerCode();
			addForm.mockRestore();
		}
	});

	it("a cancelled in-flight 2FA code that fails with 503 does not show a stale error popup", async () => {
		addInstance("http://late-code-503.test", 0, {authCookie: true});
		const logins = recordRequests("http://late-code-503.test/api/v9/auth/login", () =>
			logins.length === 1
				? json({ticket: "tk1", mfa: true, totp: true})
				: json({token: "fast-tok"}),
		);
		let answerCode!: () => void;
		const codeHeld = new Promise<void>((r) => (answerCode = r));
		const codes = recordRequests("http://late-code-503.test/api/v9/auth/mfa/totp", async () => {
			await codeHeld;
			return json({}, 503);
		});
		const addForm = vi.spyOn(Options.prototype, "addForm");
		const users: SpecialuserT[] = [];
		try {
			const {loginForm, loginButton} = await startFirstCodeLogin(
				"http://late-code-503.test",
				addForm,
				codes,
				users,
			);

			// Re-submit succeeds while the superseded TOTP POST is still on the wire.
			loginButton.click();
			await vi.waitUntil(() => users.length === 1, {timeout: 3000});

			// The superseded TOTP POST fails with 503: no stale error popup over the logged-in app.
			answerCode();
			await loginForm.idle();

			expect(document.body.textContent).not.toContain(I18n.requestFailed("503"));
			expect(await loginHeld("late-code-503.test")).toBe(false);
		} finally {
			answerCode();
			addForm.mockRestore();
		}
	});

	it("a cancelled in-flight WebAuthn assertion that fails with 503 does not show a stale error popup", async () => {
		addInstance("http://late-key-503.test", 0, {authCookie: true});
		const challenge = JSON.stringify({
			publicKey: {challenge: "abc=", allowCredentials: [{id: "id=", type: "public-key"}]},
		});
		const logins = recordRequests("http://late-key-503.test/api/v9/auth/login", () =>
			logins.length === 1
				? json({ticket: "tk-key", mfa: true, webauthn: challenge, totp: true})
				: json({token: "fast-tok"}),
		);
		let answerKey!: () => void;
		const keyHeld = new Promise<void>((r) => (answerKey = r));
		const keyPosts = recordRequests(
			"http://late-key-503.test/api/v9/auth/mfa/webauthn",
			async () => {
				await keyHeld;
				return json({}, 503);
			},
		);
		const realKey = globalThis.PublicKeyCredential;
		Object.assign(globalThis, {
			PublicKeyCredential: {parseRequestOptionsFromJSON: (options: unknown) => options},
		});
		const buffer = () => new Uint8Array([1, 2]).buffer;
		const getKey = vi.spyOn(navigator.credentials, "get").mockResolvedValue({
			rawId: buffer(),
			response: {authenticatorData: buffer(), clientDataJSON: buffer(), signature: buffer()},
		} as never);
		const addForm = vi.spyOn(Options.prototype, "addForm");
		const users: SpecialuserT[] = [];
		try {
			makeLogin(false, "", (u) => void users.push(u));
			await pickInstance("http://late-key-503.test");
			const loginForm = addForm.mock.results[0].value as {idle(): Promise<void>};
			const loginButton = newest<HTMLButtonElement>("button.createAccount");
			loginButton.click();
			await vi.waitUntil(() => keyPosts.length === 1, {timeout: 3000});

			// Re-submit succeeds while the superseded WebAuthn POST is still on the wire.
			loginButton.click();
			await vi.waitUntil(() => users.length === 1, {timeout: 3000});

			answerKey();
			await loginForm.idle();

			expect(document.body.textContent).not.toContain(I18n.requestFailed("HTTP 503"));
			expect(await loginHeld("late-key-503.test")).toBe(false);
		} finally {
			answerKey();
			addForm.mockRestore();
			Object.assign(globalThis, {PublicKeyCredential: realKey});
			getKey.mockRestore();
		}
	});
});

describe("register's cookie opt-in", () => {
	it("asks for a cookie session and stores the account without a token", async () => {
		addInstance("http://cookie-reg.test", 0, {authCookie: true});
		const regs = recordRequests("http://cookie-reg.test/api/v9/auth/register", () =>
			json({auth_mode: "cookie"}),
		);
		const addForm = vi.spyOn(Options.prototype, "addForm");
		const registered = new Promise<SpecialuserT>((res) =>
			makeRegister(false, "http://cookie-reg.test", res),
		);
		await pickInstance("http://cookie-reg.test");
		const form = addForm.mock.results.at(-1)!.value as {submit(): Promise<void>};
		addForm.mockRestore();
		// Register's own gates pass: the two (empty) passwords match; the terms box gets ticked.
		const terms = [...document.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].at(
			-1,
		)!;
		terms.checked = true;
		await form.submit();
		const user = await registered;

		expect(regs[0].headers.get("X-Machloket-Auth")).toBe("cookie");
		expect(regs[0].headers.get("X-Machloket-CSRF")).toBe("1");
		expect(user.authMode).toBe("cookie");
		expect(user.token).toBeUndefined();
	});

	it("a refused cookie registration stops holding the retry off", async () => {
		addInstance("http://reg-refused.test", 0, {authCookie: true});
		const info = stored();
		info.pendingLogouts = {"reg-refused.test": "http://reg-refused.test/api/v9"};
		localStorage.setItem("userinfos", JSON.stringify(info));
		const logouts = recordRequests("http://reg-refused.test/api/v9/auth/logout");
		const regs = recordRequests("http://reg-refused.test/api/v9/auth/register", () =>
			json({message: "nope"}, 500),
		);
		const addForm = vi.spyOn(Options.prototype, "addForm");
		makeRegister(false, "http://reg-refused.test", () => {});
		await pickInstance("http://reg-refused.test");
		const form = addForm.mock.results.at(-1)!.value as {submit(): Promise<void>};
		addForm.mockRestore();
		const terms = [...document.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].at(
			-1,
		)!;
		terms.checked = true;
		// Settled once submit resolves: the refusal is handled inside it.
		await form.submit();
		await runPendingLogouts();

		expect(regs[0].headers.get("X-Machloket-Auth")).toBe("cookie");
		expect(logouts).toHaveLength(1);
		expect(stored().pendingLogouts?.["reg-refused.test"]).toBeUndefined();
	});

	it("completes once with the submitted fields and records a pending logout if an overlapping cookie register lands late", async () => {
		addInstance("http://reg-first.test", 0, {authCookie: true});
		addInstance("http://reg-second.test", 0, {authCookie: true});
		let answerFirst!: () => void;
		const firstHeld = new Promise<void>((r) => (answerFirst = r));
		const firstRegs = recordRequests("http://reg-first.test/api/v9/auth/register", async () => {
			await firstHeld;
			return json({auth_mode: "cookie"});
		});
		const secondRegs = recordRequests("http://reg-second.test/api/v9/auth/register", () =>
			json({token: "second-reg-tok"}),
		);
		const addForm = vi.spyOn(Options.prototype, "addForm");
		const users: SpecialuserT[] = [];
		try {
			makeRegister(false, "http://reg-first.test", (u) => void users.push(u));
			await pickInstance("http://reg-first.test");
			const form = addForm.mock.results.at(-1)!.value as {
				submit(): Promise<void>;
				idle(): Promise<void>;
				names: Map<string, {value: string}>;
			};
			const terms = [...document.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].at(
				-1,
			)!;
			terms.checked = true;
			form.names.get("email")!.value = "first-reg@example.test";
			form.names.get("username")!.value = "firstuser";
			void form.submit();
			await vi.waitUntil(() => firstRegs.length === 1, {timeout: 3000});

			// Switch instance and edit fields; second submit wins first with a token.
			// Switching instances resets the TOS agreement checkbox for the new instance.
			await pickInstance("http://reg-second.test");
			terms.checked = true;
			form.names.get("email")!.value = "second-reg@example.test";
			form.names.get("username")!.value = "seconduser";
			await form.submit();
			expect(secondRegs).toHaveLength(1);
			expect(users).toHaveLength(1);
			expect(users[0].email).toBe("second-reg@example.test");
			expect(users[0].username).toBe("seconduser");

			// Edit inputs again; first submit's late cookie lands and records a pending logout
			// without firing the callback a second time.
			form.names.get("email")!.value = "after@example.test";
			answerFirst();
			await form.idle();

			expect(users).toHaveLength(1);
			expect(stored().pendingLogouts?.["reg-first.test"]).toEqual({
				api: "http://reg-first.test/api/v9",
				attempts: 0,
				since: expect.any(Number),
			});
			const {held = []} = await navigator.locks.query();
			expect(held.some((lock) => lock.name === "machloket-cookie-login:reg-first.test")).toBe(
				false,
			);
		} finally {
			answerFirst();
			addForm.mockRestore();
		}
	});
});

describe("logout", () => {
	it("treats a 401 as logged out: the account goes, with no error dialog", async () => {
		const u = storeAccount("http://dead.test", "d@x", "cookie");
		recordRequests("http://dead.test/api/v9/auth/logout", () => new Response(null, {status: 401}));

		expect(await u.logout()).toBe(true);
		expect(stored().users[u.uid]).toBeUndefined();
		expect(stored().pendingLogouts?.["dead.test"]).toBeUndefined();
	});

	async function failThenContinue(u: SpecialuserT) {
		const done = u.logout();
		await vi.waitUntil(
			() =>
				[...document.querySelectorAll("button")].find(
					(b) => b.textContent === I18n.logout.error.cont(),
				),
			{timeout: 5000},
		);
		[...document.querySelectorAll("button")]
			.find((b) => b.textContent === I18n.logout.error.cont())!
			.click();
		return done;
	}

	it("records a pending logout when a cookie account's logout fails and it is removed anyway", async () => {
		const u = storeAccount("http://flaky.test", "f@x", "cookie");
		recordRequests("http://flaky.test/api/v9/auth/logout", () => new Response(null, {status: 500}));

		expect(await failThenContinue(u)).toBe(true);
		expect(stored().users[u.uid]).toBeUndefined();
		expect(stored().pendingLogouts?.["flaky.test"]).toEqual({
			api: "http://flaky.test/api/v9",
			attempts: 0,
			since: expect.any(Number),
		});
		expect(cookieModeHosts.has("flaky.test")).toBe(true);
	});

	it("records none for a header account's failed logout", async () => {
		const u = storeAccount("http://flaky-h.test", "h@x", "header");
		recordRequests(
			"http://flaky-h.test/api/v9/auth/logout",
			() => new Response(null, {status: 500}),
		);

		expect(await failThenContinue(u)).toBe(true);
		expect(stored().pendingLogouts?.["flaky-h.test"]).toBeUndefined();
	});

	it("a cookie logout that fails removes the account and records its pending logout in one write", async () => {
		const u = storeAccount("http://order.test", "o@x", "cookie");
		recordRequests("http://order.test/api/v9/auth/logout", () => new Response(null, {status: 500}));
		const done = u.logout();
		await vi.waitFor(() => expect(newest("button")).toBeTruthy());
		// Every store state another tab could read: none may hold the live account and the
		// pending logout together, or that tab's retry would drop the entry as superseded.
		const writes: string[] = [];
		const realSetItem = Storage.prototype.setItem;
		const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (
			this: Storage,
			key: string,
			value: string,
		) {
			if (this === localStorage && key === "userinfos") writes.push(value);
			realSetItem.call(this, key, value);
		});
		[...document.querySelectorAll("button")]
			.filter((b) => b.textContent === I18n.logout.error.cont())
			.at(-1)!
			.click();
		await done;
		setItem.mockRestore();
		expect(writes).toHaveLength(1);
		const after = JSON.parse(writes[0]);
		expect(after.users[u.uid]).toBeUndefined();
		expect(after.pendingLogouts?.["order.test"]).toEqual({
			api: "http://order.test/api/v9",
			attempts: 0,
			since: expect.any(Number),
		});
	});

	it("removing a cookie account over an unreadable store warns that its pending logout is lost", async () => {
		const u = storeAccount("http://unreadable.test", "u@x", "cookie");
		localStorage.setItem("userinfos", "{");
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		await u.remove(u.serverurls.api);
		expect(warn.mock.calls.some((c) => String(c[0]).includes("pending logout"))).toBe(true);
		warn.mockRestore();
	});
});

describe("the pending logout at start", () => {
	function pending(host: string) {
		const info = stored();
		info.pendingLogouts = {...info.pendingLogouts, [host]: "http://" + host + "/api/v9"};
		localStorage.setItem("userinfos", JSON.stringify(info));
	}

	it("retries by cookie, with no Authorization, and a 204 ends it", async () => {
		pending("retry.test");
		const sent = recordRequests("http://retry.test/api/v9/auth/logout");
		await runPendingLogouts();

		expect(sent).toHaveLength(1);
		expect(sent[0].headers.get("Authorization")).toBeNull();
		expect(sent[0].headers.get("X-Machloket-CSRF")).toBe("1");
		expect(sent[0].credentials).toBe("include");
		expect(stored().pendingLogouts?.["retry.test"]).toBeUndefined();
	});

	it("without Web Locks the retry sends nothing and keeps the entry", async () => {
		pending("nolocks-retry.test");
		const sent = recordRequests("http://nolocks-retry.test/api/v9/auth/logout");
		const warn = vi.spyOn(console, "warn");
		await withoutWebLocks(() => runPendingLogouts());
		const warnings = warn.mock.calls.length;
		warn.mockRestore(); // this suite restores no mocks between tests
		// The guard stopped it, not a lock call that threw and was caught (it would warn).
		expect(warnings).toBe(0);

		expect(sent).toHaveLength(0);
		expect(stored().pendingLogouts?.["nolocks-retry.test"]).toBe(
			"http://nolocks-retry.test/api/v9",
		);
		// With the locks back the same entry goes out: the run above held it, not the entry.
		await runPendingLogouts();
		expect(sent).toHaveLength(1);
	});

	it("a 401 ends it too", async () => {
		pending("gone.test");
		recordRequests("http://gone.test/api/v9/auth/logout", () => new Response(null, {status: 401}));
		await runPendingLogouts();
		expect(stored().pendingLogouts?.["gone.test"]).toBeUndefined();
	});

	it("an unanswered retry stays for the next start", async () => {
		pending("down.test");
		recordRequests("http://down.test/api/v9/auth/logout", () => new Response(null, {status: 503}));
		await runPendingLogouts();
		expect(stored().pendingLogouts?.["down.test"]).toEqual({
			api: "http://down.test/api/v9",
			attempts: 1,
			since: expect.any(Number),
		});
	});

	it("is dropped unsent when a logged-in cookie account holds that host's cookie", async () => {
		storeAccount("http://held.test", "k@x", "cookie");
		pending("held.test");
		const sent = recordRequests("http://held.test/api/v9/auth/logout");
		await runPendingLogouts();

		expect(sent).toHaveLength(0);
		expect(stored().pendingLogouts?.["held.test"]).toBeUndefined();
	});

	it("is dropped by a newer cookie login on that host", () => {
		pending("relogin.test");
		adduser({serverurls: urlsFor("http://relogin.test"), email: "n@x", auth_mode: "cookie"});
		expect(stored().pendingLogouts?.["relogin.test"]).toBeUndefined();
	});

	it("a 403 keeps the pending logout: the cookie may still be live", async () => {
		const info = stored();
		info.pendingLogouts = {"forbid.test": "http://forbid.test/api/v9"};
		localStorage.setItem("userinfos", JSON.stringify(info));
		recordRequests(
			"http://forbid.test/api/v9/auth/logout",
			() => new Response(null, {status: 403}),
		);
		await runPendingLogouts();
		expect(stored().pendingLogouts?.["forbid.test"]).toEqual({
			api: "http://forbid.test/api/v9",
			attempts: 1,
			since: expect.any(Number),
		});
	});

	it("the retry sends to the entry's API base as stored when it runs, and clears only that entry", async () => {
		const info = stored();
		info.pendingLogouts = {"swap.test": "http://swap.test/api/v9"};
		localStorage.setItem("userinfos", JSON.stringify(info));
		const sent = recordRequests("http://swap.test/api/v9/auth/logout", () => {
			// Written while the request is out: a newer entry for the host.
			const now = stored();
			now.pendingLogouts = {"swap.test": "http://swap.test/v2/api/v9"};
			localStorage.setItem("userinfos", JSON.stringify(now));
			return new Response(null, {status: 204});
		});
		await runPendingLogouts();
		expect(sent).toHaveLength(1);
		expect(stored().pendingLogouts?.["swap.test"]).toBe("http://swap.test/v2/api/v9");
	});

	it("a rejected retry doesn't stall a cookie login on its host", async () => {
		const info = stored();
		info.pendingLogouts = {"reject.test": "http://reject.test/api/v9"};
		localStorage.setItem("userinfos", JSON.stringify(info));
		const locks = navigator.locks;
		Object.defineProperty(navigator, "locks", {
			configurable: true,
			value: {request: () => Promise.reject(new Error("lock failed"))},
		});
		try {
			await expect(runPendingLogouts()).resolves.toBeUndefined();
		} finally {
			Object.defineProperty(navigator, "locks", {configurable: true, value: locks});
		}
	});

	it("malformed pending-logout entries are dropped, not retried or thrown on", async () => {
		const info = stored() as any;
		info.pendingLogouts = {"bad.test": 42, "junk host": "http://junk/api/v9"};
		localStorage.setItem("userinfos", JSON.stringify(info));
		await expect(runPendingLogouts()).resolves.toBeUndefined();
		expect(() =>
			adduser({
				serverurls: {...urlsFor("http://junk"), authCookie: true},
				email: "j@x",
				auth_mode: "cookie",
			}),
		).not.toThrow();
		expect(stored().pendingLogouts ?? {}).toEqual({});
	});
});

describe("a login over a stored cookie record", () => {
	it("a header login replacing the same account's cookie record records a pending logout, so the orphaned cookie is ended", () => {
		const old = storeAccount("http://swap.test", "s@x", "cookie");
		const fresh = adduser({serverurls: urlsFor("http://swap.test"), email: "s@x", token: "t2"});
		expect(fresh.uid).toBe(old.uid);
		expect(stored().pendingLogouts?.["swap.test"]).toEqual({
			api: "http://swap.test/api/v9",
			attempts: 0,
			since: expect.any(Number),
		});
	});

	it("a cookie login demotes another logged-in cookie account on the same hostname, any port", () => {
		const older = storeAccount("http://slot.test:3001", "a@x", "cookie");
		const newer = adduser({
			serverurls: {...urlsFor("http://slot.test:3002"), authCookie: true},
			email: "b@x",
			auth_mode: "cookie",
		});
		// One browser cookie per hostname: it is the newer login's now.
		expect(stored().users[older.uid].loggedin).toBe(false);
		expect(stored().users[older.uid].auth_mode).toBeUndefined();
		expect(stored().users[newer.uid].auth_mode).toBe("cookie");
	});

	it("a header login over a live cookie record records the replaced record's API base", () => {
		const old = new Specialuser({
			serverurls: {...urlsFor("http://moved.test"), api: "http://moved.test/old/api/v9"},
			email: "m@x",
			auth_mode: "cookie",
			loggedin: true,
		});
		const info = stored();
		info.users[old.uid] = old.toJSON();
		localStorage.setItem("userinfos", JSON.stringify(info));
		adduser({serverurls: urlsFor("http://moved.test"), email: "m@x", token: "t"});
		expect(stored().pendingLogouts?.["moved.test"]).toEqual({
			api: "http://moved.test/old/api/v9",
			attempts: 0,
			since: expect.any(Number),
		});
	});

	it("a cookie login for the same account on a new API hostname orphans the old hostname's cookie", () => {
		const old = storeAccount("http://old-api.test", "h@x", "cookie");
		// Same uid (email + wellknown); the instance's API moved to another hostname.
		adduser({
			serverurls: {
				...urlsFor("http://new-api.test"),
				wellknown: old.serverurls.wellknown,
				authCookie: true,
			},
			email: "h@x",
			auth_mode: "cookie",
		});
		expect(stored().pendingLogouts?.["old-api.test"]).toEqual({
			api: "http://old-api.test/api/v9",
			attempts: 0,
			since: expect.any(Number),
		});
	});

	it("adduser doesn't throw over a same-uid stored record whose API isn't a URL", () => {
		const good = urlsFor("http://malformed.test");
		const info = stored();
		const uid = "m@x" + good.wellknown;
		info.users[uid] = {serverurls: {...good, api: "not a url"}, email: "m@x", auth_mode: "cookie"};
		localStorage.setItem("userinfos", JSON.stringify(info));
		expect(() =>
			adduser({serverurls: {...good, authCookie: true}, email: "m@x", auth_mode: "cookie"}),
		).not.toThrow();
	});
});

describe("pending logout retry and age caps (TASK-162)", () => {
	function seedEntry(host: string, entry: unknown) {
		const info = stored() as {pendingLogouts?: Record<string, unknown>};
		info.pendingLogouts = {...info.pendingLogouts, [host]: entry};
		localStorage.setItem("userinfos", JSON.stringify(info));
	}

	it("records new pending logouts with {api, attempts: 0, since}", () => {
		const before = Date.now();
		storeAccount("http://shape.test", "s@x", "cookie");
		adduser({serverurls: urlsFor("http://shape.test"), email: "s@x", token: "t2"});
		const after = Date.now();

		const entry = stored().pendingLogouts?.["shape.test"] as unknown as {
			api: string;
			attempts: number;
			since: number;
		};
		expect(entry).toEqual({
			api: "http://shape.test/api/v9",
			attempts: 0,
			since: expect.any(Number),
		});
		expect(entry.since).toBeGreaterThanOrEqual(before);
		expect(entry.since).toBeLessThanOrEqual(after);
	});

	it("increments attempts on non-2xx/401 failures and drops with a warning on the 10th failed attempt", async () => {
		const host = "always503.test";
		cookieModeHosts.add(host);
		seedEntry(host, {api: `http://${host}/api/v9`, attempts: 0, since: Date.now()});
		const sent = recordRequests(
			`http://${host}/api/v9/auth/logout`,
			() => new Response(null, {status: 503}),
		);
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		try {
			for (let i = 1; i < PENDING_LOGOUT_MAX_ATTEMPTS; i++) {
				await runPendingLogouts();
				const entry = stored().pendingLogouts?.[host] as unknown as {
					api: string;
					attempts: number;
					since: number;
				};
				expect(entry).toMatchObject({api: `http://${host}/api/v9`, attempts: i});
				expect(cookieModeHosts.has(host)).toBe(true);
			}
			expect(sent).toHaveLength(PENDING_LOGOUT_MAX_ATTEMPTS - 1);

			// Final failed attempt hits the cap: dropped with a warning; cookieModeHosts stays
			// add-only for the rest of this session (the cookie may still be live).
			await runPendingLogouts();
			expect(sent).toHaveLength(PENDING_LOGOUT_MAX_ATTEMPTS);
			expect(stored().pendingLogouts?.[host]).toBeUndefined();
			expect(cookieModeHosts.has(host)).toBe(true);
			expect(
				warn.mock.calls.some(
					(c) =>
						String(c[0]).toLowerCase().includes("dropping") &&
						String(c[1]) === host &&
						String(c[2]).includes("retry cap"),
				),
			).toBe(true);

			// Subsequent start sends nothing and no longer re-adds the host to cookieModeHosts.
			cookieModeHosts.delete(host);
			getBulkUsers();
			expect(cookieModeHosts.has(host)).toBe(false);
			await runPendingLogouts();
			expect(sent).toHaveLength(PENDING_LOGOUT_MAX_ATTEMPTS);
		} finally {
			warn.mockRestore();
			cookieModeHosts.delete(host);
		}
	});

	it("keeps cookieModeHosts and withholds unmarked credentials for a plain header account after a capped or age drop", async () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		const capHost = "withhold-cap.test";
		const ageHost = "withhold-age.test";
		try {
			// Plain header account with authCookie unset alongside an already-capped pending logout.
			const uCap = new Specialuser({
				serverurls: urlsFor(`http://${capHost}`),
				email: "h1@x",
				token: "tok-h1",
				loggedin: true,
			});
			const info1 = stored() as {
				currentuser: string | null;
				users: Record<string, any>;
				pendingLogouts?: Record<string, unknown>;
			};
			info1.users[uCap.uid] = uCap.toJSON();
			info1.pendingLogouts = {
				[capHost]: {
					api: `http://${capHost}/api/v9`,
					attempts: PENDING_LOGOUT_MAX_ATTEMPTS,
					since: Date.now(),
				},
			};
			localStorage.setItem("userinfos", JSON.stringify(info1));
			getBulkUsers();
			expect(cookieModeHosts.has(capHost)).toBe(true);

			await runPendingLogouts();
			expect(stored().pendingLogouts?.[capHost]).toBeUndefined();
			// Cookie may still be live in the browser: cookieModeHosts stays add-only in-session.
			expect(cookieModeHosts.has(capHost)).toBe(true);
			const capReqs = recordRequests(`http://${capHost}/api/v9/channels/1`);
			await fetch(`http://${capHost}/api/v9/channels/1`, {headers: {Authorization: "tok-h1"}});
			expect(capReqs).toHaveLength(1);
			expect(capReqs[0].credentials).not.toBe("include");
			expect(
				warn.mock.calls.some((c) => String(c[1]) === capHost && String(c[2]).includes("retry cap")),
			).toBe(true);

			// Same for an age-expired entry (2 attempts, 30d old): warning names the age cap and
			// unmarked requests still omit credentials.
			const uAge = new Specialuser({
				serverurls: urlsFor(`http://${ageHost}`),
				email: "h2@x",
				token: "tok-h2",
				loggedin: true,
			});
			const info2 = stored() as {
				currentuser: string | null;
				users: Record<string, any>;
				pendingLogouts?: Record<string, unknown>;
			};
			info2.users[uAge.uid] = uAge.toJSON();
			info2.pendingLogouts = {
				[ageHost]: {
					api: `http://${ageHost}/api/v9`,
					attempts: 2,
					since: Date.now() - PENDING_LOGOUT_MAX_AGE_MS,
				},
			};
			localStorage.setItem("userinfos", JSON.stringify(info2));
			getBulkUsers();
			expect(cookieModeHosts.has(ageHost)).toBe(true);

			await runPendingLogouts();
			expect(stored().pendingLogouts?.[ageHost]).toBeUndefined();
			expect(cookieModeHosts.has(ageHost)).toBe(true);
			const ageReqs = recordRequests(`http://${ageHost}/api/v9/channels/2`);
			await fetch(`http://${ageHost}/api/v9/channels/2`, {headers: {Authorization: "tok-h2"}});
			expect(ageReqs).toHaveLength(1);
			expect(ageReqs[0].credentials).not.toBe("include");
			expect(
				warn.mock.calls.some(
					(c) =>
						String(c[1]) === ageHost &&
						String(c[2]).includes("30d age cap") &&
						!String(c[2]).includes("retry cap"),
				),
			).toBe(true);

			// On a fresh start (in-memory cookieModeHosts rebuilt from storage), the dropped
			// entries no longer keep either host in cookieModeHosts.
			cookieModeHosts.delete(capHost);
			cookieModeHosts.delete(ageHost);
			getBulkUsers();
			expect(cookieModeHosts.has(capHost)).toBe(false);
			expect(cookieModeHosts.has(ageHost)).toBe(false);
		} finally {
			warn.mockRestore();
			cookieModeHosts.delete(capHost);
			cookieModeHosts.delete(ageHost);
		}
	});

	it("counts network throws toward the attempt cap and drops after max failures", async () => {
		const host = "neterr.test";
		cookieModeHosts.add(host);
		seedEntry(host, {
			api: `http://${host}/api/v9`,
			attempts: PENDING_LOGOUT_MAX_ATTEMPTS - 1,
			since: Date.now(),
		});
		const sent = recordRequests(`http://${host}/api/v9/auth/logout`, () =>
			Promise.reject(new TypeError("Failed to fetch")),
		);
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		try {
			await runPendingLogouts();
			expect(sent).toHaveLength(1);
			expect(stored().pendingLogouts?.[host]).toBeUndefined();
			expect(cookieModeHosts.has(host)).toBe(true);
			expect(
				warn.mock.calls.some(
					(c) =>
						String(c[0]).toLowerCase().includes("dropping") &&
						String(c[1]) === host &&
						String(c[2]).includes("retry cap"),
				),
			).toBe(true);
		} finally {
			warn.mockRestore();
			cookieModeHosts.delete(host);
		}
	});

	it("drops entries aged >= max age unsent with an age-cap warning", async () => {
		const host = "expired.test";
		cookieModeHosts.add(host);
		seedEntry(host, {
			api: `http://${host}/api/v9`,
			attempts: 2,
			since: Date.now() - PENDING_LOGOUT_MAX_AGE_MS,
		});
		const sent = recordRequests(`http://${host}/api/v9/auth/logout`);
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		try {
			await runPendingLogouts();
			expect(sent).toHaveLength(0);
			expect(stored().pendingLogouts?.[host]).toBeUndefined();
			expect(cookieModeHosts.has(host)).toBe(true);
			expect(
				warn.mock.calls.some(
					(c) =>
						String(c[0]).toLowerCase().includes("dropping") &&
						String(c[1]) === host &&
						String(c[2]).includes("30d age cap"),
				),
			).toBe(true);
		} finally {
			warn.mockRestore();
			cookieModeHosts.delete(host);
		}
	});

	it("drops entries pre-seeded at attempts >= cap unsent with a retry-cap warning", async () => {
		const host = "already-capped.test";
		cookieModeHosts.add(host);
		seedEntry(host, {
			api: `http://${host}/api/v9`,
			attempts: PENDING_LOGOUT_MAX_ATTEMPTS,
			since: Date.now(),
		});
		const sent = recordRequests(`http://${host}/api/v9/auth/logout`);
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		try {
			await runPendingLogouts();
			expect(sent).toHaveLength(0);
			expect(stored().pendingLogouts?.[host]).toBeUndefined();
			expect(cookieModeHosts.has(host)).toBe(true);
			expect(
				warn.mock.calls.some(
					(c) =>
						String(c[0]).toLowerCase().includes("dropping") &&
						String(c[1]) === host &&
						String(c[2]).includes("retry cap"),
				),
			).toBe(true);
		} finally {
			warn.mockRestore();
			cookieModeHosts.delete(host);
		}
	});

	it("re-populates cookieModeHosts on a fresh start from another port's pending logout or a live cookie-mode account", async () => {
		const slot = "shared-prune.test";
		cookieModeHosts.add(slot);
		seedEntry(`${slot}:3001`, {
			api: `http://${slot}:3001/api/v9`,
			attempts: PENDING_LOGOUT_MAX_ATTEMPTS,
			since: Date.now(),
		});
		seedEntry(`${slot}:3002`, {api: `http://${slot}:3002/api/v9`, attempts: 0, since: Date.now()});
		recordRequests(
			`http://${slot}:3002/api/v9/auth/logout`,
			() => new Response(null, {status: 503}),
		);
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		try {
			await runPendingLogouts();
			expect(stored().pendingLogouts?.[`${slot}:3001`]).toBeUndefined();
			expect(stored().pendingLogouts?.[`${slot}:3002`]).toBeDefined();
			cookieModeHosts.delete(slot);
			getBulkUsers();
			expect(cookieModeHosts.has(slot)).toBe(true);

			// Adding a cookie-mode account on :3003 makes runPendingLogouts() clear :3002 via
			// slotHasCookieAccount (not via a cap); the live cookie-mode account still keeps the
			// hostname in cookieModeHosts on a fresh start.
			storeAccount(`http://${slot}:3003`, "c@x", "cookie");
			await runPendingLogouts();
			expect(stored().pendingLogouts?.[`${slot}:3002`]).toBeUndefined();
			cookieModeHosts.delete(slot);
			getBulkUsers();
			expect(cookieModeHosts.has(slot)).toBe(true);
		} finally {
			warn.mockRestore();
			cookieModeHosts.delete(slot);
		}
	});

	it("does not burn an attempt when a cookie login is in flight on the same hostname", async () => {
		const host = "inflight-budget.test";
		const since = Date.now();
		seedEntry(host, {api: `http://${host}/api/v9`, attempts: 3, since});
		let releaseLock!: () => void;
		let acquiredLock!: () => void;
		const held = new Promise<void>((res) => (releaseLock = res));
		const acquired = new Promise<void>((res) => (acquiredLock = res));
		const sent = recordRequests(`http://${host}/api/v9/auth/logout`);
		const lockDone = navigator.locks.request(`machloket-cookie-login:${host}`, async () => {
			acquiredLock();
			await held;
		});
		try {
			await acquired;
			await runPendingLogouts();
			expect(sent).toHaveLength(0);
			expect(stored().pendingLogouts?.[host]).toEqual({
				api: `http://${host}/api/v9`,
				attempts: 3,
				since,
			});
		} finally {
			releaseLock();
			await lockDone;
		}
	});

	it("does not clobber a newer entry for the same api written while a retry is in flight", async () => {
		const host = "same-api-newer.test";
		const oldSince = Date.now() - 10_000;
		const newSince = Date.now();
		seedEntry(host, {
			api: `http://${host}/api/v9`,
			attempts: PENDING_LOGOUT_MAX_ATTEMPTS - 1,
			since: oldSince,
		});
		recordRequests(`http://${host}/api/v9/auth/logout`, () => {
			seedEntry(host, {api: `http://${host}/api/v9`, attempts: 0, since: newSince});
			return new Response(null, {status: 503});
		});
		await runPendingLogouts();
		expect(stored().pendingLogouts?.[host]).toEqual({
			api: `http://${host}/api/v9`,
			attempts: 0,
			since: newSince,
		});
	});

	it("drops malformed object entries on read (bad attempts, non-positive since, mismatched host)", async () => {
		const now = Date.now();
		const info = stored() as {pendingLogouts?: Record<string, unknown>};
		info.pendingLogouts = {
			"neg.test": {api: "http://neg.test/api/v9", attempts: -1, since: now},
			"float.test": {api: "http://float.test/api/v9", attempts: 1.5, since: now},
			"zero-since.test": {api: "http://zero-since.test/api/v9", attempts: 0, since: 0},
			"wrong-host.test": {api: "http://other.test/api/v9", attempts: 0, since: now},
			"good.test": {api: "http://good.test/api/v9", attempts: 2, since: now},
		};
		localStorage.setItem("userinfos", JSON.stringify(info));
		const sentGood = recordRequests("http://good.test/api/v9/auth/logout");
		await runPendingLogouts();
		expect(sentGood).toHaveLength(1);
		expect(stored().pendingLogouts ?? {}).toEqual({});
	});

	it("keeps cookieModeHosts add-only in-session on 204/401 clear and drops it on fresh start unless an authCookie header account remains", async () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		try {
			// 204 clear leaves cookieModeHosts add-only in-session; fresh start drops it.
			const cleared204 = "prune-204.test";
			cookieModeHosts.add(cleared204);
			seedEntry(cleared204, {api: `http://${cleared204}/api/v9`, attempts: 0, since: Date.now()});
			recordRequests(
				`http://${cleared204}/api/v9/auth/logout`,
				() => new Response(null, {status: 204}),
			);
			await runPendingLogouts();
			expect(stored().pendingLogouts?.[cleared204]).toBeUndefined();
			expect(cookieModeHosts.has(cleared204)).toBe(true);
			cookieModeHosts.delete(cleared204);
			getBulkUsers();
			expect(cookieModeHosts.has(cleared204)).toBe(false);

			// 401 clear behaves the same way.
			const cleared401 = "prune-401.test";
			cookieModeHosts.add(cleared401);
			seedEntry(cleared401, {api: `http://${cleared401}/api/v9`, attempts: 0, since: Date.now()});
			recordRequests(
				`http://${cleared401}/api/v9/auth/logout`,
				() => new Response(null, {status: 401}),
			);
			await runPendingLogouts();
			expect(stored().pendingLogouts?.[cleared401]).toBeUndefined();
			expect(cookieModeHosts.has(cleared401)).toBe(true);
			cookieModeHosts.delete(cleared401);
			getBulkUsers();
			expect(cookieModeHosts.has(cleared401)).toBe(false);

			// Header account with serverurls.authCookie === true re-populates cookieModeHosts on fresh start.
			const hdrHost = "prune-header-authcookie.test";
			cookieModeHosts.add(hdrHost);
			storeAccount(`http://${hdrHost}`, "h@x", "header", true, true);
			seedEntry(hdrHost, {api: `http://${hdrHost}/api/v9`, attempts: 10, since: Date.now()});
			await runPendingLogouts();
			expect(stored().pendingLogouts?.[hdrHost]).toBeUndefined();
			cookieModeHosts.delete(hdrHost);
			getBulkUsers();
			expect(cookieModeHosts.has(hdrHost)).toBe(true);
		} finally {
			warn.mockRestore();
			cookieModeHosts.delete("prune-204.test");
			cookieModeHosts.delete("prune-401.test");
			cookieModeHosts.delete("prune-header-authcookie.test");
		}
	});

	it("does not clobber a newer object entry when an in-flight legacy string retry settles with 204", async () => {
		const host204 = "legacy-vs-obj-204.test";
		const fresh204 = {api: `http://${host204}/api/v9`, attempts: 0, since: Date.now()};
		seedEntry(host204, fresh204.api);
		recordRequests(`http://${host204}/api/v9/auth/logout`, () => {
			seedEntry(host204, fresh204);
			return new Response(null, {status: 204});
		});
		await runPendingLogouts();
		expect(stored().pendingLogouts?.[host204]).toEqual(fresh204);
	});

	it("does not clobber a newer object entry when an in-flight legacy string retry settles with 503", async () => {
		const host503 = "legacy-vs-obj-503.test";
		const fresh503 = {api: `http://${host503}/api/v9`, attempts: 0, since: Date.now()};
		seedEntry(host503, fresh503.api);
		recordRequests(`http://${host503}/api/v9/auth/logout`, () => {
			seedEntry(host503, fresh503);
			return new Response(null, {status: 503});
		});
		await runPendingLogouts();
		expect(stored().pendingLogouts?.[host503]).toEqual(fresh503);
	});
});

describe("the gateway for a cookie account", () => {
	const RealWebSocket = globalThis.WebSocket;
	let FakeWebSocket: typeof import("./test/gateway").FakeWebSocket;
	let gatewayUser: typeof import("./test/gateway").gatewayUser;
	beforeEach(async () => {
		({FakeWebSocket, gatewayUser} = await import("./test/gateway"));
		FakeWebSocket.sockets = [];
		globalThis.WebSocket = FakeWebSocket as never;
	});
	afterEach(() => {
		globalThis.WebSocket = RealWebSocket;
	});

	it("sends IDENTIFY with no token key", () => {
		const user = gatewayUser();
		Object.defineProperty(user, "token", {value: undefined});
		user.initwebsocket();
		const ws = FakeWebSocket.sockets.at(-1)!;
		ws.emit("open", {});
		const identify = ws.sent.find((m) => m.op === 2) as {d: Record<string, unknown>};
		expect("token" in identify.d).toBe(false);
	});

	it("sends RESUME with no token key", () => {
		const user = gatewayUser();
		Object.defineProperty(user, "token", {value: undefined});
		user.session_id = "s1";
		user.resume_gateway_url = "wss://gw.test";
		user.initwebsocket(true);
		const ws = FakeWebSocket.sockets.at(-1)!;
		ws.emit("open", {});
		const resume = ws.sent.find((m) => m.op === 6) as {d: Record<string, unknown>};
		expect(resume).toBeDefined();
		expect("token" in resume.d).toBe(false);
	});

	it("keeps READY's auth_token out of a cookie account", () => {
		const u = storeAccount("http://ready.test", "r@x", "cookie");
		const lu = Object.assign(Object.create(Localuser.prototype), {
			userinfo: u,
			headers: {"X-Machloket-CSRF": "1"},
		});
		lu.adoptReadyToken("leaked");
		expect(u.token).toBeUndefined();
		expect("token" in u.json).toBe(false);
		expect(lu.headers.Authorization).toBeUndefined();
	});

	it("still adopts READY's auth_token for a header account", () => {
		const u = storeAccount("http://ready-h.test", "rh@x", "header");
		const lu = Object.assign(Object.create(Localuser.prototype), {
			userinfo: u,
			headers: {Authorization: u.token},
		});
		lu.adoptReadyToken("rotated");
		expect(u.token).toBe("rotated");
		expect(lu.headers.Authorization).toBe("rotated");
	});
});
