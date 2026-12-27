import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {captureRequests, recordRequests} from "./test/setup";

const {Localuser} = await import("./localuser");
const {I18n} = await import("./i18n");
const {VerifyEmailScreen, REQUIRE_VERIFIED_EMAIL} = await import("./verifyEmailScreen");
const {Options} = await import("./settings");
const {Specialuser} = await import("./utils/utils.js");
const {buildAccountHeaders} = await import("./utils/accountHeaders");
const {pageNav} = await import("./utils/netUtils");
const {
	apiFetch,
	clearVerifyEmailRequiredHandler,
	noteActiveAccount,
	resetUnauthorizedNavForTests,
	setVerifyEmailRequiredHandler,
} = await import("./utils/apiFetch");
const {FakeWebSocket, gatewayUser} = await import("./test/gateway");
const {setCovered} = await import("./utils/covers");
// @ts-expect-error Vite's ?inline CSS import isn't typed in tsconfig
const {default: styleCss} = await import("./public/style.css?inline");
await I18n.done;

const sheet = document.createElement("style");
sheet.textContent = styleCss;
document.head.append(sheet);

const API = "http://verify-email.test/api/v9";
const SAVED_USERINFOS = localStorage.getItem("userinfos");

function mountDom() {
	document.body.innerHTML = `
		<div id="verifyEmailScreen" class="verifyEmailScreen" role="dialog" aria-modal="true" aria-labelledby="verifyEmailTitle" hidden>
			<div class="verifyEmailCard">
				<h1 id="verifyEmailTitle" tabindex="-1"></h1>
				<p id="verifyEmailText"></p>
				<p id="verifyEmailAddress" hidden></p>
				<p id="verifyEmailStatus" role="status" aria-live="polite" hidden></p>
				<div class="verifyEmailActions">
					<button id="verifyEmailResend" type="button" class="primary"></button>
					<button id="verifyEmailChange" type="button"></button>
					<button id="verifyEmailLogout" type="button"></button>
				</div>
			</div>
		</div>
		<div id="page"></div>
	`;
}

function makeDeps(overrides: Partial<ConstructorParameters<typeof VerifyEmailScreen>[0]> = {}) {
	const userinfo = new Specialuser({
		serverurls: {
			api: API,
			cdn: "http://verify-email.test",
			gateway: "ws://verify-email.test",
			wellknown: "http://verify-email.test",
		},
		email: "unconfirmed@verify-email.test",
		token: "tok-unverified",
		loggedin: true,
		localuserStore: {guilds: {}, channels: {}, user: {}},
	});
	const adoptRotatedToken = vi.fn();
	const logout = vi.fn(async () => true);
	const deps: ConstructorParameters<typeof VerifyEmailScreen>[0] = {
		api: () => API,
		headers: () => buildAccountHeaders(userinfo),
		noJsonHeaders: () => buildAccountHeaders(userinfo, {json: false}),
		email: () => userinfo.email,
		mfaRetry: () => ({factor: "totp", token: () => null, store: () => {}}),
		adoptRotatedToken,
		logout,
		...overrides,
	};
	return {deps, userinfo, adoptRotatedToken, logout};
}

beforeEach(() => {
	mountDom();
	resetUnauthorizedNavForTests();
	localStorage.setItem("userinfos", JSON.stringify({currentuser: null, users: {}}));
});

afterEach(() => {
	resetUnauthorizedNavForTests();
	vi.restoreAllMocks();
	document.body.replaceChildren();
	if (SAVED_USERINFOS === null) localStorage.removeItem("userinfos");
	else localStorage.setItem("userinfos", SAVED_USERINFOS);
});

describe("VerifyEmailScreen", () => {
	it("stays hidden when READY has no REQUIRE_VERIFIED_EMAIL and opens full-screen when present", () => {
		const {deps} = makeDeps();
		const screen = new VerifyEmailScreen(deps);
		const el = document.getElementById("verifyEmailScreen")!;
		const page = document.getElementById("page")!;

		screen.applyReady(null, "ok@verify-email.test");
		expect(el.hidden).toBe(true);
		expect(page.inert).toBe(false);

		screen.applyReady(REQUIRE_VERIFIED_EMAIL, "new@verify-email.test");
		expect(el.hidden).toBe(false);
		expect(page.inert).toBe(true);
		expect(document.activeElement).toBe(document.getElementById("verifyEmailTitle"));
		expect(document.getElementById("verifyEmailTitle")!.textContent).toBe(I18n.verifyEmail.title());
		expect(document.getElementById("verifyEmailText")!.textContent).toBe(I18n.verifyEmail.notice());
		expect(document.getElementById("verifyEmailAddress")!.textContent).toBe(
			"new@verify-email.test",
		);
		expect(document.getElementById("verifyEmailResend")!.textContent).toBe(
			I18n.verifyEmail.resend(),
		);
	});

	it("dismisses without reload on USER_UPDATE verified=true and on READY without flag", () => {
		const {deps} = makeDeps();
		const screen = new VerifyEmailScreen(deps);
		const el = document.getElementById("verifyEmailScreen")!;
		const page = document.getElementById("page")!;

		screen.applyReady(REQUIRE_VERIFIED_EMAIL, "new@verify-email.test");
		expect(el.hidden).toBe(false);
		expect(page.inert).toBe(true);
		expect(document.activeElement).toBe(document.getElementById("verifyEmailTitle"));

		screen.applyUserUpdate({verified: false, email: "updated@verify-email.test"});
		expect(el.hidden).toBe(false);
		expect(document.getElementById("verifyEmailAddress")!.textContent).toBe(
			"updated@verify-email.test",
		);

		screen.applyUserUpdate({verified: true});
		expect(el.hidden).toBe(true);
		expect(page.inert).toBe(false);

		screen.applyReady(REQUIRE_VERIFIED_EMAIL);
		expect(el.hidden).toBe(false);
		screen.applyReady(undefined);
		expect(el.hidden).toBe(true);
		expect(page.inert).toBe(false);
	});

	for (const [label, status, expected] of [
		["204 sent", 204, () => I18n.verifyEmail.sent()],
		["400 already verified or missing", 400, () => I18n.verifyEmail.alreadyOrMissing()],
		["503 mail not configured", 503, () => I18n.verifyEmail.mailUnavailable()],
		["429 rate limited", 429, () => I18n.verifyEmail.rateLimited()],
		["500 server error", 500, () => I18n.verifyEmail.failed()],
	] as const) {
		it(`resend calls POST /auth/verify/resend without Content-Type JSON and handles ${label}`, async () => {
			if (status === 400) {
				recordRequests(API + "/users/@me", () => Response.json({verified: false}));
			}
			let resolveRes!: (res: Response) => void;
			const reqs = recordRequests(
				API + "/auth/verify/resend",
				() =>
					new Promise<Response>((resolve) => {
						resolveRes = resolve;
					}),
			);
			const {deps} = makeDeps();
			const screen = new VerifyEmailScreen(deps);
			screen.applyReady(REQUIRE_VERIFIED_EMAIL);

			const btn = document.getElementById("verifyEmailResend") as HTMLButtonElement;
			btn.click();
			await vi.waitUntil(() => reqs.length === 1, {timeout: 2000});

			expect(btn.disabled).toBe(true);
			expect(btn.textContent).toBe(I18n.verifyEmail.sending());
			expect(reqs[0].headers.get("Authorization")).toBe("tok-unverified");
			expect(reqs[0].headers.get("Content-Type")).toBeNull();

			resolveRes(new Response(null, {status}));
			await vi.waitUntil(() => !btn.disabled, {timeout: 2000});

			expect(btn.textContent).toBe(I18n.verifyEmail.resend());
			const statusEl = document.getElementById("verifyEmailStatus")!;
			expect(statusEl.hidden).toBe(false);
			expect(statusEl.textContent).toBe(expected());
		});
	}

	it("stop() abandons an in-flight resend so a switched-away account cannot touch the screen", async () => {
		let resolveRes!: (res: Response) => void;
		recordRequests(
			API + "/auth/verify/resend",
			() =>
				new Promise<Response>((resolve) => {
					resolveRes = resolve;
				}),
		);
		const {deps} = makeDeps();
		const screen = new VerifyEmailScreen(deps);
		screen.applyReady(REQUIRE_VERIFIED_EMAIL);

		(document.getElementById("verifyEmailResend") as HTMLButtonElement).click();
		screen.stop();
		expect(document.getElementById("verifyEmailScreen")!.hidden).toBe(true);
		expect(document.getElementById("page")!.inert).toBe(false);

		// Re-open the gate (e.g. next account) before the old request settles so the stops guard
		// itself — not merely `!this.shown` — must discard the stale response.
		screen.applyReady(REQUIRE_VERIFIED_EMAIL);
		const btn = document.getElementById("verifyEmailResend") as HTMLButtonElement;
		expect(btn.disabled).toBe(false);

		resolveRes(new Response(null, {status: 204}));
		await Promise.resolve();
		await Promise.resolve();
		expect(document.getElementById("verifyEmailStatus")!.textContent).toBe("");
		expect(btn.disabled).toBe(false);
	});

	it("change email submits PATCH /users/@me/, rotates token, updates address, and closes dialog", async () => {
		const patches = captureRequests(API + "/users/@me/", () =>
			Response.json({email: "fixed@verify-email.test", token: "rotated-tok"}),
		);
		const forms: Array<{submit(): Promise<void>; names: Map<string, {value: string}>}> = [];
		const addForm = Options.prototype.addForm;
		vi.spyOn(Options.prototype, "addForm").mockImplementation(function (
			this: InstanceType<typeof Options>,
			...args: Parameters<typeof addForm>
		) {
			const f = addForm.apply(this, args);
			forms.push(f as unknown as {submit(): Promise<void>; names: Map<string, {value: string}>});
			return f;
		});

		const {deps, adoptRotatedToken} = makeDeps();
		const screen = new VerifyEmailScreen(deps);
		screen.applyReady(REQUIRE_VERIFIED_EMAIL, "typo@verify-email.test");

		(document.getElementById("verifyEmailChange") as HTMLButtonElement).click();
		expect(forms).toHaveLength(1);
		forms[0].names.get("password")!.value = "my-secret";
		forms[0].names.get("email")!.value = "fixed@verify-email.test";
		await forms[0].submit();

		expect(patches).toEqual([{password: "my-secret", email: "fixed@verify-email.test"}]);
		expect(adoptRotatedToken).toHaveBeenCalledWith("rotated-tok");
		expect(document.getElementById("verifyEmailAddress")!.textContent).toBe(
			"fixed@verify-email.test",
		);
		expect(document.getElementById("verifyEmailStatus")!.textContent).toBe(
			I18n.verifyEmail.emailUpdated(),
		);
	});

	it("log out calls logout() and navigates to /login (or /channels/@me if another account remains)", async () => {
		const go = vi.spyOn(pageNav, "go").mockImplementation(() => {});
		const {deps, logout} = makeDeps();
		const screen = new VerifyEmailScreen(deps);
		screen.applyReady(REQUIRE_VERIFIED_EMAIL);

		(document.getElementById("verifyEmailLogout") as HTMLButtonElement).click();
		await vi.waitUntil(() => go.mock.calls.length === 1, {timeout: 2000});
		expect(logout).toHaveBeenCalledTimes(1);
		expect(go).toHaveBeenCalledWith("/login");

		go.mockClear();
		localStorage.setItem(
			"userinfos",
			JSON.stringify({currentuser: "other", users: {other: {email: "other@test"}}}),
		);
		(document.getElementById("verifyEmailLogout") as HTMLButtonElement).click();
		await vi.waitUntil(() => go.mock.calls.length === 1, {timeout: 2000});
		expect(go).toHaveBeenCalledWith("/channels/@me");
	});

	it("shows an error status and clears aria-busy when logout rejects", async () => {
		const {deps} = makeDeps({
			logout: vi.fn(async () => {
				throw new Error("network down");
			}),
		});
		const screen = new VerifyEmailScreen(deps);
		screen.applyReady(REQUIRE_VERIFIED_EMAIL);

		const btn = document.getElementById("verifyEmailLogout") as HTMLButtonElement;
		btn.click();
		await vi.waitUntil(() => !btn.hasAttribute("aria-busy"), {timeout: 2000});
		expect(document.getElementById("verifyEmailStatus")!.textContent).toBe(
			I18n.verifyEmail.logoutFailed(),
		);
	});

	it("resend 400 re-checks GET /users/@me and dismisses when the account is already verified", async () => {
		recordRequests(API + "/auth/verify/resend", () => new Response(null, {status: 400}));
		const meReqs = recordRequests(API + "/users/@me", () => Response.json({verified: true}));
		const {deps} = makeDeps();
		const screen = new VerifyEmailScreen(deps);
		screen.applyReady(REQUIRE_VERIFIED_EMAIL);

		const btn = document.getElementById("verifyEmailResend") as HTMLButtonElement;
		btn.click();
		await vi.waitUntil(() => document.getElementById("verifyEmailScreen")!.hidden, {timeout: 2000});

		expect(meReqs).toHaveLength(1);
		expect(document.getElementById("page")!.inert).toBe(false);
	});

	it("makes siblings outside #page inert via setCovered and uses CSS stacking token for Change Email", () => {
		const banner = document.createElement("div");
		banner.id = "recoveryBanner";
		banner.innerHTML = `<button id="recoveryBannerCancel">Cancel</button>`;
		const loading = document.createElement("div");
		loading.id = "loading";
		const existingModal = document.createElement("div");
		existingModal.classList.add("background");
		document.body.append(loading, banner, existingModal);

		const {deps} = makeDeps();
		const screen = new VerifyEmailScreen(deps);
		const el = document.getElementById("verifyEmailScreen")!;
		const page = document.getElementById("page")!;

		screen.applyReady(REQUIRE_VERIFIED_EMAIL, "user@verify-email.test");
		expect(page.inert).toBe(true);
		expect(banner.inert).toBe(true);
		expect(existingModal.inert).toBe(true);
		// #loading sits above #verifyEmailScreen (z-index 110 > 105) and must stay interactive
		// while visible so its splash account switcher remains clickable.
		expect(loading.inert).toBe(false);

		// Opening Change Email uses a shared CSS stacking class instead of inline zIndex = "200",
		// sits above #verifyEmailScreen, and stays interactive if show() is called again.
		(document.getElementById("verifyEmailChange") as HTMLButtonElement).click();
		const changeBg = [...document.querySelectorAll<HTMLElement>(".background")].find(
			(node) => node !== existingModal,
		)!;
		expect(changeBg).toBeDefined();
		expect(changeBg.classList.contains("aboveOverlay")).toBe(true);
		expect(changeBg.style.zIndex).toBe("");
		expect(Number(getComputedStyle(changeBg).zIndex)).toBeGreaterThan(
			Number(getComputedStyle(el).zIndex),
		);
		screen.show();
		expect(changeBg.inert).toBe(false);

		// Routing through setCovered preserves other covers on #page when VerifyEmailScreen hides.
		setCovered("other-cover", "#page", true);
		try {
			screen.hide();
			expect(banner.inert).toBe(false);
			expect(existingModal.inert).toBe(false);
			expect(page.inert).toBe(true);
		} finally {
			setCovered("other-cover", "#page", false);
		}
		expect(page.inert).toBe(false);
	});
});

describe("apiFetch 403 email-verification refusal", () => {
	it("opens the confirm-email gate on 403 code 40002 or REQUIRE_VERIFIED_EMAIL for the active account only", async () => {
		const {userinfo} = makeDeps();
		const other = new Specialuser({
			serverurls: userinfo.serverurls,
			email: "other@verify-email.test",
			token: "tok-other",
			loggedin: true,
			localuserStore: {guilds: {}, channels: {}, user: {}},
		});
		const onRequired = vi.fn();
		noteActiveAccount(userinfo.uid, userinfo);
		setVerifyEmailRequiredHandler(userinfo.uid, userinfo, onRequired);

		// Ordinary 403 (missing permission) does NOT trigger.
		captureRequests(API + "/channels/1/messages", () =>
			Response.json({code: 50013, message: "Missing Permissions"}, {status: 403}),
		);
		await apiFetch(API + "/channels/1/messages", {headers: buildAccountHeaders(userinfo)});
		await new Promise((r) => setTimeout(r, 20));
		expect(onRequired).not.toHaveBeenCalled();

		// 403 code 40002 for another (non-active) account does NOT trigger.
		captureRequests(API + "/channels/2/messages", () =>
			Response.json({code: 40002, message: "Verify account"}, {status: 403}),
		);
		await apiFetch(API + "/channels/2/messages", {headers: buildAccountHeaders(other)});
		await new Promise((r) => setTimeout(r, 20));
		expect(onRequired).not.toHaveBeenCalled();

		// 403 code 40002 from another host/origin does NOT trigger.
		captureRequests("http://other-host.test/api/v9/channels/2/messages", () =>
			Response.json({code: 40002, message: "Verify account"}, {status: 403}),
		);
		await apiFetch("http://other-host.test/api/v9/channels/2/messages", {
			headers: buildAccountHeaders(userinfo),
		});
		await new Promise((r) => setTimeout(r, 20));
		expect(onRequired).not.toHaveBeenCalled();

		// 403 code 40002 for active account triggers.
		await apiFetch(API + "/channels/2/messages", {headers: buildAccountHeaders(userinfo)});
		await vi.waitUntil(() => onRequired.mock.calls.length === 1, {timeout: 2000});

		// 403 with required_action = REQUIRE_VERIFIED_EMAIL for active account triggers.
		captureRequests(API + "/channels/3/messages", () =>
			Response.json({required_action: REQUIRE_VERIFIED_EMAIL}, {status: 403}),
		);
		await apiFetch(API + "/channels/3/messages", {headers: buildAccountHeaders(userinfo)});
		await vi.waitUntil(() => onRequired.mock.calls.length === 2, {timeout: 2000});

		// Cleared on unload.
		clearVerifyEmailRequiredHandler(userinfo);
		await apiFetch(API + "/channels/3/messages", {headers: buildAccountHeaders(userinfo)});
		await new Promise((r) => setTimeout(r, 20));
		expect(onRequired).toHaveBeenCalledTimes(2);
	});
});

describe("Localuser gateway wiring for verifyEmailScreen", () => {
	it("passes own USER_UPDATE verified=true to verifyEmailScreenState and stops on unload", async () => {
		const realWebSocket = globalThis.WebSocket;
		FakeWebSocket.sockets = [];
		globalThis.WebSocket = FakeWebSocket as unknown as typeof WebSocket;
		try {
			const user = gatewayUser();
			user.initialized = true;
			user.user = {id: "me-1"};
			user.userMap = new Map();
			user.initwebsocket(true);
			const ws = FakeWebSocket.sockets[0];
			ws.emit("open", {});
			await Promise.resolve();

			// Another user's USER_UPDATE does not dismiss our gate.
			ws.emit("message", {
				data: JSON.stringify({
					op: 0,
					t: "USER_UPDATE",
					s: 1,
					d: {id: "someone-else", verified: true},
				}),
			});
			await new Promise((r) => setTimeout(r, 20));
			expect(user.verifyEmailScreenState.applyUserUpdate).not.toHaveBeenCalled();

			// Own USER_UPDATE passes through.
			ws.emit("message", {
				data: JSON.stringify({op: 0, t: "USER_UPDATE", s: 2, d: {id: "me-1", verified: true}}),
			});
			await vi.waitUntil(
				() => user.verifyEmailScreenState.applyUserUpdate.mock.calls.length === 1,
				{
					timeout: 2000,
				},
			);
			expect(user.verifyEmailScreenState.applyUserUpdate).toHaveBeenCalledWith({
				id: "me-1",
				verified: true,
			});

			vi.spyOn(user, "disconnectComposer").mockImplementation(() => {});
			vi.spyOn(user, "outoffocus").mockImplementation(() => {});
			user.unload();
			expect(user.verifyEmailScreenState.stop).toHaveBeenCalledTimes(1);
		} finally {
			globalThis.WebSocket = realWebSocket;
		}
	});

	it("re-registers the 403 verification handler on gottenReady after unload and skips when swapped", async () => {
		const {userinfo} = makeDeps();
		noteActiveAccount(userinfo.uid, userinfo);
		const verifyEmailScreenState = {
			applyReady: vi.fn(),
			applyUserUpdate: vi.fn(),
			show: vi.fn(),
			stop: vi.fn(),
		};
		const user = Object.assign(Object.create(Localuser.prototype), {
			userinfo,
			info: {api: API},
			guilds: [],
			channelids: new Map(),
			inrelation: new Set(),
			userMap: new Map(),
			swapped: false,
			recoveryBannerState: {refresh: vi.fn(async () => {}), apply: vi.fn(), stop: vi.fn()},
			verifyEmailScreenState,
			keepWaitingFiles: () => {},
			clearChannelFocus: () => {},
			clearPendingUrlGuild: () => {},
			revokeChannelFakeUrls: () => {},
			refreshInstanceConfig: async () => {},
			disconnectComposer: () => {},
			outoffocus: () => {},
			mdBox: () => {},
		});

		captureRequests(API + "/channels/9/messages", () =>
			Response.json({code: 40002, message: "Verify account"}, {status: 403}),
		);

		// Simulate backoff reconnect unload clearing the 403 handler.
		user.unload();
		await apiFetch(API + "/channels/9/messages", {headers: buildAccountHeaders(userinfo)});
		await new Promise((r) => setTimeout(r, 20));
		expect(verifyEmailScreenState.show).not.toHaveBeenCalled();

		// A fresh READY on reconnect calls applyReady (with userinfo email fallback) and restores
		// the 403 handler.
		await user
			.gottenReady({
				d: {
					required_action: REQUIRE_VERIFIED_EMAIL,
					user_settings: {guild_folders: []},
					user: {id: "me-1", username: "me"},
				},
			})
			.catch(() => {});
		expect(verifyEmailScreenState.applyReady).toHaveBeenCalledWith(
			REQUIRE_VERIFIED_EMAIL,
			userinfo.email,
		);

		await apiFetch(API + "/channels/9/messages", {headers: buildAccountHeaders(userinfo)});
		await vi.waitUntil(() => verifyEmailScreenState.show.mock.calls.length === 1, {timeout: 2000});

		// Once swapped away, neither READY nor a 403 opens the screen.
		user.swapped = true;
		user.unload();
		verifyEmailScreenState.applyReady.mockClear();
		await user
			.gottenReady({
				d: {
					required_action: REQUIRE_VERIFIED_EMAIL,
					user_settings: {guild_folders: []},
					user: {id: "me-1", username: "me"},
				},
			})
			.catch(() => {});
		expect(verifyEmailScreenState.applyReady).not.toHaveBeenCalled();
		await apiFetch(API + "/channels/9/messages", {headers: buildAccountHeaders(userinfo)});
		await new Promise((r) => setTimeout(r, 20));
		expect(verifyEmailScreenState.show).toHaveBeenCalledTimes(1);
	});
});
