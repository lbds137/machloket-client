import {afterEach, beforeAll, describe, expect, it, vi} from "vitest";
import {captureRequests, drain, recordRequests} from "../test/setup";
// @ts-expect-error Vite's ?inline import; its vite/client types aren't loaded here
import styleCss from "../public/style.css?inline";
// @ts-expect-error Vite's ?inline import; its vite/client types aren't loaded here
import themesCss from "../themes.css?inline";

// Match index.ts module evaluation order.
const {Localuser} = await import("../localuser");
const {I18n} = await import("../i18n");
const {Settings} = await import("../settings");
const {UserPreferences} = await import("../utils/storage/userPreferences");
const {fetchAuthorizedApps, mountAuthorizedApps, revokeAuthorizedApp} =
	await import("./authorizedApps");
await I18n.done;

const API = "http://authapps.test/api/v9";
const CDN = "http://cdn.authapps.test";
const TOKENS = `${API}/oauth2/tokens`;
const HEADERS = {Authorization: "tok-alice"};

function makeEntry(overrides: Record<string, unknown> = {}) {
	return {
		id: "900000000000000001",
		application: {
			id: "900000000000000001",
			name: "Tzurot Web",
			icon: "abc_123",
			description: "Companion web app",
			bot_public: false,
		},
		scopes: ["identify", "email"],
		expires: "2027-06-15T12:00:00.000Z",
		...overrides,
	};
}

function settingsUser() {
	return Object.assign(Object.create(Localuser.prototype), {
		info: {api: API, cdn: CDN, wellknown: "http://authapps.test"},
		headers: HEADERS,
		user: {
			id: "me",
			pronouns: "",
			bio: {rawString: ""},
			getpfpsrc: () => "",
			clone: () => ({
				pronouns: "",
				bio: "",
				buildprofile: async () => document.createElement("div"),
			}),
		},
		rights: {allow: 0, hasPermission: () => false},
		inrelation: new Set(),
		channelids: new Map(),
		userinfo: {localuserStore: {guilds: {}, channels: {}, user: {}}},
		userMap: new Map(),
		guilds: [],
		trace: [],
	}) as unknown as InstanceType<typeof Localuser>;
}

function stubOtherSettingsRoutes() {
	captureRequests(API + "/users/@me/connections", () => Response.json([]));
	captureRequests(API + "/connections", () => Response.json({}));
	captureRequests(API + "/teams", () => Response.json([]));
	captureRequests(API + "/applications", () => Response.json([]));
	captureRequests(API + "/policies/instance/", () => Response.json({instanceName: "T"}));
	captureRequests(API + "/auth/sessions", () => Response.json({user_sessions: []}));
}

let styleTag: HTMLStyleElement | undefined;
beforeAll(() => {
	styleTag = document.createElement("style");
	styleTag.textContent = `${themesCss}\n${styleCss}`;
	document.head.append(styleTag);
});

afterEach(() => {
	document.body.className = "";
	document.body.replaceChildren();
	document.documentElement.style.removeProperty("--accent-color");
	window.history.replaceState(null, "", window.location.pathname + window.location.search);
	vi.restoreAllMocks();
});

describe("authorizedApps API helpers", () => {
	it("fetchAuthorizedApps validates array shape, normalizes entries, and rejects malformed payloads", async () => {
		captureRequests(TOKENS, () =>
			Response.json([
				makeEntry(),
				makeEntry({
					id: "900000000000000002",
					application: {id: "900000000000000002", name: "", icon: "../bad", description: "  "},
					scopes: ["openid", "", 42],
					expires: "not-a-date",
				}),
				{bad: true},
			]),
		);

		const res = await fetchAuthorizedApps(API, HEADERS);
		expect(Array.isArray(res)).toBe(true);
		if (Array.isArray(res)) {
			expect(res).toHaveLength(2);
			expect(res[0]).toEqual({
				id: "900000000000000001",
				application: {
					id: "900000000000000001",
					name: "Tzurot Web",
					icon: "abc_123",
					description: "Companion web app",
				},
				scopes: ["identify", "email"],
				expires: "2027-06-15T12:00:00.000Z",
			});
			expect(res[1]).toEqual({
				id: "900000000000000002",
				application: {
					id: "900000000000000002",
					name: "",
					icon: "../bad",
					description: null,
				},
				scopes: ["openid"],
				expires: null,
			});
		}

		// Non-array JSON and all-malformed arrays return invalidResponse instead of a false empty list.
		captureRequests(TOKENS, () => Response.json({unexpected: true}));
		expect(await fetchAuthorizedApps(API, HEADERS)).toBe(I18n.oauth2.invalidResponse());

		captureRequests(TOKENS, () => Response.json([{garbage: 1}]));
		expect(await fetchAuthorizedApps(API, HEADERS)).toBe(I18n.oauth2.invalidResponse());

		// Empty array is valid.
		captureRequests(TOKENS, () => Response.json([]));
		expect(await fetchAuthorizedApps(API, HEADERS)).toEqual([]);

		// Server refusal and network error return refusalText.
		captureRequests(TOKENS, () => Response.json({message: "rate limited"}, {status: 429}));
		expect(await fetchAuthorizedApps(API, HEADERS)).toBe(I18n.requestFailed("rate limited"));

		captureRequests(TOKENS, () => Promise.reject(new TypeError("Failed to fetch")));
		expect(await fetchAuthorizedApps(API, HEADERS)).toBe(I18n.requestFailed("offline"));
	});

	it("revokeAuthorizedApp URL-encodes the token id, returns true on 204 or 404, and returns refusalText on error", async () => {
		const fetchSpy = vi.spyOn(globalThis, "fetch");
		captureRequests(`${TOKENS}/app%2F1`, () => new Response(null, {status: 204}));
		expect(await revokeAuthorizedApp(API, HEADERS, "app/1")).toBe(true);
		const [url, init] = fetchSpy.mock.calls.at(-1) ?? [];
		expect(String(url)).toBe(`${TOKENS}/app%2F1`);
		expect(init?.method).toBe("DELETE");

		captureRequests(`${TOKENS}/missing`, () =>
			Response.json({message: "Unknown token"}, {status: 404}),
		);
		expect(await revokeAuthorizedApp(API, HEADERS, "missing")).toBe(true);

		captureRequests(`${TOKENS}/broken`, () =>
			Response.json({message: "Server error"}, {status: 500}),
		);
		expect(await revokeAuthorizedApp(API, HEADERS, "broken")).toBe(
			I18n.requestFailed("Server error"),
		);
	});
});

describe("Authorized Apps User Settings UI", () => {
	it("loads lazily only when Your account / Authorized Apps opens, lists apps, and deauthorizes with double-click guard", async () => {
		stubOtherSettingsRoutes();
		const tokenRequests = recordRequests(TOKENS, () =>
			Response.json([
				makeEntry({
					id: "900000000000000001",
					application: {
						id: "900000000000000001",
						name: "<b>Safe App</b>",
						icon: null,
						description: "Reads profile",
					},
					scopes: ["identify", "email", "custom.read"],
					expires: "2027-06-15T12:00:00.000Z",
				}),
				makeEntry({
					id: "900000000000000002",
					application: {
						id: "900000000000000002",
						name: "",
						icon: null,
						description: null,
					},
					scopes: [],
					expires: null,
				}),
			]),
		);

		let releaseDelete: ((res: Response) => void) | undefined;
		const deleteReqs = recordRequests(
			`${TOKENS}/900000000000000001`,
			() =>
				new Promise<Response>((resolve) => {
					releaseDelete = resolve;
				}),
		);
		const deleteSecondReqs = recordRequests(
			`${TOKENS}/900000000000000002`,
			() => new Response(null, {status: 204}),
		);

		const u = settingsUser();
		await u.showusersettings();
		await drain();
		// Opening Settings lands on App settings; Authorized Apps must not fetch until opened.
		expect(tokenRequests).toHaveLength(0);

		const tab = [...document.querySelectorAll<HTMLButtonElement>(".SettingsButton")].find(
			(b) => b.textContent === I18n.oauth2.authorizedAppsTitle(),
		);
		expect(tab).not.toBeUndefined();
		tab!.click();

		await vi.waitFor(() => expect(document.querySelectorAll(".oauthAuthAppCard")).toHaveLength(2));
		expect(tokenRequests).toHaveLength(1);

		const cards = document.querySelectorAll(".oauthAuthAppCard");
		// App name renders via textContent (never HTML injection).
		expect(cards[0].querySelector(".oauthAuthAppName")?.textContent).toBe("<b>Safe App</b>");
		expect(cards[0].querySelector(".oauthAuthAppName b")).toBeNull();
		expect(cards[0].querySelector(".oauthAuthAppDesc")?.textContent).toBe("Reads profile");
		expect(cards[0].querySelector(".oauthAuthAppInitials")?.textContent).toBe("<");

		const chips = [...cards[0].querySelectorAll(".oauthAuthAppScopeChip")].map(
			(el) => el.textContent,
		);
		expect(chips).toEqual([
			I18n.oauth2.scopes.identify.title(),
			I18n.oauth2.scopes.email.title(),
			"custom.read",
		]);
		expect(cards[0].querySelector(".oauthAuthAppExpires")?.textContent).toContain("2027");

		// Empty application name falls back to translated placeholder + initials badge.
		expect(cards[1].querySelector(".oauthAuthAppName")?.textContent).toBe(
			I18n.oauth2.authorizedAppsUnknownApp("900000000000000002"),
		);
		expect(cards[1].querySelector(".oauthAuthAppInitials")).not.toBeNull();

		// Clicking Deauthorize opens a confirmation dialog naming the app without sending DELETE yet.
		const firstBtn = cards[0].querySelector<HTMLButtonElement>(".oauthDeauthorizeButton")!;
		expect(firstBtn.getAttribute("aria-label")).toBe(I18n.oauth2.deauthorizeApp("<b>Safe App</b>"));
		firstBtn.click();
		// Clicking again while confirm dialog is open does not stack a second dialog.
		firstBtn.click();
		expect(document.querySelectorAll(".oauthDeauthorizeDialog")).toHaveLength(1);
		expect(deleteReqs).toHaveLength(0);
		const dialog = document.querySelector<HTMLElement>(".oauthDeauthorizeDialog")!;
		const labelled = dialog.closest('[role="dialog"]')!;
		expect(labelled).toBe(dialog.parentElement);
		expect(labelled.getAttribute("aria-modal")).toBe("true");
		expect(labelled.getAttribute("aria-label")).toBe(
			I18n.oauth2.deauthorizeConfirmTitle("<b>Safe App</b>"),
		);
		expect(dialog.textContent).toContain(I18n.oauth2.deauthorizeConfirmTitle("<b>Safe App</b>"));
		expect(dialog.textContent).toContain(I18n.oauth2.deauthorizeConfirmBody("<b>Safe App</b>"));

		// Cancelling closes the dialog, sends no DELETE, and returns focus to the card button.
		const cancelBtn = dialog.querySelector<HTMLButtonElement>(".oauthDeauthorizeCancelButton")!;
		expect(document.activeElement).toBe(cancelBtn);
		cancelBtn.click();
		await vi.waitFor(() => expect(document.querySelector(".oauthDeauthorizeDialog")).toBeNull());
		expect(deleteReqs).toHaveLength(0);
		expect(document.activeElement).toBe(firstBtn);

		// Pressing Escape also cancels cleanly without sending DELETE and restores focus.
		firstBtn.click();
		const escDialog = document.querySelector<HTMLElement>(".oauthDeauthorizeDialog")!;
		escDialog.parentElement!.dispatchEvent(
			new KeyboardEvent("keydown", {key: "Escape", bubbles: true}),
		);
		await vi.waitFor(() => expect(document.querySelector(".oauthDeauthorizeDialog")).toBeNull());
		expect(deleteReqs).toHaveLength(0);
		expect(document.activeElement).toBe(firstBtn);

		// Confirming (even with a double-click on Confirm) sends only ONE DELETE and disables the card button.
		firstBtn.click();
		const confirmBtn = document.querySelector<HTMLButtonElement>(".oauthDeauthorizeConfirmButton")!;
		confirmBtn.click();
		confirmBtn.click();
		await vi.waitFor(() => expect(deleteReqs).toHaveLength(1));
		await vi.waitFor(() => expect(document.querySelector(".oauthDeauthorizeDialog")).toBeNull());
		expect(firstBtn.disabled).toBe(true);
		expect(firstBtn.getAttribute("aria-busy")).toBe("true");
		expect(firstBtn.textContent).toBe(I18n.oauth2.deauthorizing());

		releaseDelete!(new Response(null, {status: 204}));
		await vi.waitFor(() => expect(document.querySelectorAll(".oauthAuthAppCard")).toHaveLength(1));
		// Focus moves cleanly to the next remaining card's Deauthorize button.
		const lastBtn = document.querySelector<HTMLButtonElement>(".oauthDeauthorizeButton")!;
		expect(document.activeElement).toBe(lastBtn);

		// Revoking the final app transitions cleanly to the empty state and focuses subtitle
		// (keeping focus in the section without double-announcing the role="status" live region).
		lastBtn.click();
		document.querySelector<HTMLButtonElement>(".oauthDeauthorizeConfirmButton")!.click();
		await vi.waitFor(() => expect(deleteSecondReqs).toHaveLength(1));
		await vi.waitFor(() => expect(document.querySelector(".oauthDeauthorizeDialog")).toBeNull());
		await vi.waitFor(() => expect(document.querySelectorAll(".oauthAuthAppCard")).toHaveLength(0));
		const status = document.querySelector<HTMLElement>(".oauthAuthAppsStatus")!;
		expect(status.hidden).toBe(false);
		expect(status.getAttribute("role")).toBe("status");
		expect(status.getAttribute("aria-live")).toBeNull();
		expect(status.textContent).toBe(I18n.oauth2.authorizedAppsEmpty());
		const subtitle = document.querySelector<HTMLElement>(".oauthAuthAppsSubtitle")!;
		expect(document.activeElement).toBe(subtitle);
	});

	it("treats a 404 on DELETE as already revoked, removing the stale card without an error banner", async () => {
		recordRequests(TOKENS, () =>
			Response.json([
				makeEntry({
					id: "stale-1",
					application: {id: "stale-1", name: "Stale App", icon: null, description: null},
				}),
				makeEntry({
					id: "kept-2",
					application: {id: "kept-2", name: "Kept App", icon: null, description: null},
				}),
			]),
		);
		recordRequests(`${TOKENS}/stale-1`, () =>
			Response.json({message: "Unknown token"}, {status: 404}),
		);

		const settings = new Settings("User");
		const opt = settings.addButton("Authorized Apps", {noSubmit: true});
		mountAuthorizedApps(opt, {api: API, cdn: CDN, headers: HEADERS});
		document.body.append(opt.generateHTML());

		await vi.waitFor(() => expect(document.querySelectorAll(".oauthAuthAppCard")).toHaveLength(2));

		const firstBtn = document.querySelector<HTMLButtonElement>(".oauthDeauthorizeButton")!;
		firstBtn.click();
		document.querySelector<HTMLButtonElement>(".oauthDeauthorizeConfirmButton")!.click();

		await vi.waitFor(() => expect(document.querySelector(".oauthDeauthorizeDialog")).toBeNull());
		await vi.waitFor(() => expect(document.querySelectorAll(".oauthAuthAppCard")).toHaveLength(1));
		expect(document.querySelector(".oauthAuthAppName")?.textContent).toBe("Kept App");
		const alert = document.querySelector<HTMLElement>(".oauthAuthAppsError")!;
		expect(alert.hidden).toBe(true);
		expect(document.activeElement).toBe(
			document.querySelector<HTMLButtonElement>(".oauthDeauthorizeButton"),
		);
	});

	it("renders a safe CDN app icon and swaps to an initials badge on load error", async () => {
		recordRequests(TOKENS, () =>
			Response.json([
				makeEntry({
					id: "900000000000000001",
					application: {
						id: "900000000000000001",
						name: "<b>Safe App</b>",
						icon: "icon_hash",
						description: null,
					},
				}),
			]),
		);

		const settings = new Settings("User");
		const opt = settings.addButton("Authorized Apps", {noSubmit: true});
		const {reload} = mountAuthorizedApps(opt, {api: API, cdn: CDN, headers: () => HEADERS});
		// Keep detached while awaiting reload() so no real DNS error task can race before we inspect
		// the constructed <img> and trigger its error handler explicitly.
		const panel = opt.generateHTML();
		await reload();

		const img = panel.querySelector<HTMLImageElement>(".oauthAuthAppIcon");
		expect(img?.src).toBe(`${CDN}/app-icons/900000000000000001/icon_hash.png`);
		expect(img?.loading).toBe("lazy");
		img!.dispatchEvent(new Event("error"));
		expect(panel.querySelector(".oauthAuthAppIcon")).toBeNull();
		expect(panel.querySelector(".oauthAuthAppInitials")?.textContent).toBe("<");
	});

	it("does not resurrect a revoked app when an older in-flight reload settles later, and formats past expiries", async () => {
		let releaseStaleReload: ((res: Response) => void) | undefined;
		let getCalls = 0;
		const appA = makeEntry({
			id: "app-a",
			application: {id: "app-a", name: "App A", icon: null, description: null},
			expires: "2020-01-10T00:00:00.000Z",
		});
		const appB = makeEntry({
			id: "app-b",
			application: {id: "app-b", name: "App B", icon: null, description: null},
			expires: "2099-01-10T00:00:00.000Z",
		});
		recordRequests(TOKENS, () => {
			getCalls++;
			if (getCalls === 1) return Response.json([appA, appB]);
			return new Promise<Response>((resolve) => {
				releaseStaleReload = resolve;
			});
		});
		recordRequests(`${TOKENS}/app-a`, () => new Response(null, {status: 204}));

		const settings = new Settings("User");
		const opt = settings.addButton("Authorized Apps", {noSubmit: true});
		const {reload} = mountAuthorizedApps(opt, {api: API, cdn: CDN, headers: () => HEADERS});
		document.body.append(opt.generateHTML());

		await vi.waitFor(() => expect(document.querySelectorAll(".oauthAuthAppCard")).toHaveLength(2));
		const expiryTexts = [...document.querySelectorAll(".oauthAuthAppExpires")].map(
			(el) => el.textContent,
		);
		expect(expiryTexts[0]).toContain("expired");
		expect(expiryTexts[1]).toContain("expires");

		// Kick off a reload that stalls while the user revokes App A.
		const pendingReload = reload();
		await vi.waitFor(() => expect(releaseStaleReload).toBeDefined());

		const firstDeauth = document.querySelector<HTMLButtonElement>(".oauthDeauthorizeButton")!;
		firstDeauth.click();
		document.querySelector<HTMLButtonElement>(".oauthDeauthorizeConfirmButton")!.click();
		await vi.waitFor(() => expect(document.querySelector(".oauthDeauthorizeDialog")).toBeNull());
		await vi.waitFor(() => expect(document.querySelectorAll(".oauthAuthAppCard")).toHaveLength(1));

		// The pre-delete reload arrives with both apps; it must be ignored so App A stays gone.
		releaseStaleReload!(Response.json([appA, appB]));
		await pendingReload;
		await drain();
		expect(document.querySelectorAll(".oauthAuthAppCard")).toHaveLength(1);
		expect(document.querySelector(".oauthAuthAppName")?.textContent).toBe("App B");
	});

	it("renders GET refusal inline without a modal Dialog, and recovers button state on DELETE refusal", async () => {
		stubOtherSettingsRoutes();
		recordRequests(TOKENS, () => Response.json({message: "Service unavailable"}, {status: 503}));

		const u = settingsUser();
		await u.showusersettings();
		const tab = [...document.querySelectorAll<HTMLButtonElement>(".SettingsButton")].find(
			(b) => b.textContent === I18n.oauth2.authorizedAppsTitle(),
		)!;
		tab.click();

		await vi.waitFor(() => {
			const alert = document.querySelector<HTMLElement>(".oauthAuthAppsError");
			expect(alert?.hidden).toBe(false);
			expect(alert?.textContent).toBe(I18n.requestFailed("Service unavailable"));
		});
		// Must never pop up a modal dialog for a settings-section GET refusal.
		expect(document.querySelector(".dialog, .dialogModal")).toBeNull();

		// Now test DELETE refusal: card stays, inline alert renders, button re-enables.
		recordRequests(TOKENS, () => Response.json([makeEntry()]));
		recordRequests(`${TOKENS}/900000000000000001`, () =>
			Response.json({message: "Failed to revoke"}, {status: 500}),
		);
		const appTab = [...document.querySelectorAll<HTMLButtonElement>(".SettingsButton")].find(
			(b) => b.textContent === I18n.localuser.appearance(),
		)!;
		appTab.click();
		tab.click();
		await vi.waitFor(() => expect(document.querySelectorAll(".oauthAuthAppCard")).toHaveLength(1));

		const btn = document.querySelector<HTMLButtonElement>(".oauthDeauthorizeButton")!;
		btn.click();
		document.querySelector<HTMLButtonElement>(".oauthDeauthorizeConfirmButton")!.click();
		await vi.waitFor(() => expect(document.querySelector(".oauthDeauthorizeDialog")).toBeNull());
		await vi.waitFor(() => {
			const alert = document.querySelector<HTMLElement>(".oauthAuthAppsError");
			expect(alert?.hidden).toBe(false);
			expect(alert?.textContent).toBe(I18n.requestFailed("Failed to revoke"));
		});
		expect(document.querySelectorAll(".oauthAuthAppCard")).toHaveLength(1);
		expect(btn.disabled).toBe(false);
		expect(btn.textContent).toBe(I18n.oauth2.deauthorize());
	});

	it("ignores stale overlapping reload responses", async () => {
		let releaseFirst: ((res: Response) => void) | undefined;
		let call = 0;
		recordRequests(TOKENS, () => {
			call++;
			if (call === 1) {
				return new Promise<Response>((resolve) => {
					releaseFirst = resolve;
				});
			}
			return Response.json([
				makeEntry({
					id: "2",
					application: {id: "2", name: "Fresh App", icon: null, description: null},
				}),
			]);
		});

		const settings = new Settings("User");
		const opt = settings.addButton("Authorized Apps", {noSubmit: true});
		const {reload} = mountAuthorizedApps(opt, {api: API, cdn: CDN, headers: HEADERS});
		document.body.append(opt.generateHTML());

		await vi.waitFor(() => expect(releaseFirst).toBeDefined());
		await reload();
		expect(document.querySelector(".oauthAuthAppName")?.textContent).toBe("Fresh App");

		// Late stale first response must not overwrite the newer list.
		releaseFirst!(
			Response.json([
				makeEntry({
					id: "1",
					application: {id: "1", name: "Stale App", icon: null, description: null},
				}),
			]),
		);
		await drain();
		expect(document.querySelector(".oauthAuthAppName")?.textContent).toBe("Fresh App");
	});

	it("meets WCAG AA contrast (>=4.5:1) and >=24px interactive targets across all built-in themes", async () => {
		recordRequests(TOKENS, () =>
			Response.json([makeEntry({application: {...makeEntry().application, icon: null}})]),
		);

		const settings = new Settings("User");
		const opt = settings.addButton("Authorized Apps", {noSubmit: true});
		mountAuthorizedApps(opt, {api: API, cdn: CDN, headers: HEADERS});

		const settingsCard = document.createElement("div");
		settingsCard.className = "settingsCard";
		settingsCard.append(opt.generateHTML());
		document.body.append(settingsCard);

		await vi.waitFor(() => expect(document.querySelectorAll(".oauthAuthAppCard")).toHaveLength(1));

		const errorBox = document.querySelector<HTMLElement>(".oauthAuthAppsError")!;
		errorBox.textContent = "Test error";
		errorBox.hidden = false;

		const channels = (color: string) => {
			const nums = color.match(/-?\d+(\.\d+)?(e-?\d+)?/g)!.map(Number);
			const srgb = color.startsWith("color(");
			const [r, g, b] = nums.slice(0, 3).map((v) => (srgb ? v * 255 : v));
			return [r, g, b, nums[3] ?? 1];
		};
		const over = (top: string, under: string) => {
			const [r, g, b, a] = channels(top);
			const base = channels(under);
			const mixed = [r, g, b].map((v, i) => v * a + base[i] * (1 - a));
			return `rgb(${mixed.join(", ")})`;
		};
		const lum = (color: string) => {
			const [r, g, b] = channels(color)
				.slice(0, 3)
				.map((v) => {
					const c = v / 255;
					return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
				});
			return 0.2126 * r + 0.7152 * g + 0.0722 * b;
		};
		const ratio = (fg: string, bg: string) => {
			const l1 = lum(over(fg, bg));
			const l2 = lum(bg);
			return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
		};

		const noTrans = document.createElement("style");
		noTrans.textContent = "* { transition: none !important; }";
		document.head.append(noTrans);
		const defaultAccent = new UserPreferences().accentColor;
		const themes: Array<{theme: string; accent: string}> = [
			{theme: "Dark", accent: defaultAccent},
			{theme: "Light", accent: defaultAccent},
			{theme: "WHITE", accent: defaultAccent},
			{theme: "Onyx", accent: defaultAccent},
			{theme: "Fuzzy", accent: defaultAccent},
			{theme: "BetMidrash", accent: defaultAccent},
			{theme: "BetMidrash-Light", accent: defaultAccent},
			{theme: "BetMidrash-AMOLED", accent: defaultAccent},
			{theme: "Dark-Accent", accent: defaultAccent},
			{theme: "Dark-Accent", accent: "#ffff00"},
			{theme: "Dark-Accent", accent: "#000000"},
			{theme: "Dark-Accent", accent: "#ffffff"},
		];

		try {
			for (const {theme, accent} of themes) {
				const tag = `${theme}(${accent})`;
				document.documentElement.style.setProperty("--accent-color", accent);
				document.body.className = `${theme}-theme`;
				const sectionBg = getComputedStyle(settingsCard).backgroundColor;
				const appCardBg = over(
					getComputedStyle(document.querySelector(".oauthAuthAppCard")!).backgroundColor,
					sectionBg,
				);

				for (const [selector, under] of [
					[".oauthAuthAppsSubtitle", sectionBg],
					[".oauthAuthAppName", appCardBg],
					[".oauthAuthAppDesc", appCardBg],
					[".oauthAuthAppScopesLabel", appCardBg],
					[".oauthAuthAppExpires", appCardBg],
				] as const) {
					const el = document.querySelector<HTMLElement>(selector)!;
					expect(
						ratio(getComputedStyle(el).color, under),
						`${tag} ${selector} contrast`,
					).toBeGreaterThanOrEqual(4.5);
				}

				for (const [selector, under] of [
					[".oauthAuthAppsError", sectionBg],
					[".oauthDeauthorizeButton", appCardBg],
					[".oauthAuthAppScopeChip", appCardBg],
					[".oauthAuthAppInitials", appCardBg],
				] as const) {
					const el = document.querySelector<HTMLElement>(selector)!;
					const cs = getComputedStyle(el);
					const bg = over(cs.backgroundColor, under);
					expect(ratio(cs.color, bg), `${tag} ${selector} contrast`).toBeGreaterThanOrEqual(4.5);
					if (el.tagName === "BUTTON") {
						expect(
							el.getBoundingClientRect().height,
							`${tag} ${selector} height`,
						).toBeGreaterThanOrEqual(24);
					}
				}
			}
		} finally {
			noTrans.remove();
			document.documentElement.style.setProperty("--accent-color", defaultAccent);
		}
	});
});
