import {afterEach, describe, expect, it, vi} from "vitest";
import {addInstance, captureRequests} from "./test/setup";

// Entry import order: localuser first for browser ESM cycle evaluation.
const {Localuser} = await import("./localuser");
const {I18n} = await import("./i18n");
const {adduser, SW} = await import("./utils/utils");
const {pageNav} = await import("./utils/netUtils");
const {NotificationSoundManager} = await import("./utils/notificationSound");
const {
	ACCOUNT_HANDOFF_KEY,
	APP_RELOAD_KEY,
	loadAccountHandoff,
	readItem,
	resetSettingOverlayForTests,
	resetSettingOverlayMemoryForTests,
} = await import("./utils/storage/settingOverlay");
await I18n.done;

const API = "http://refresh-btns.test/api/v9";

function stubFullLocalStorage() {
	const origSetItem = Storage.prototype.setItem;
	vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (
		this: Storage,
		key: string,
		value: string,
	) {
		if (this === localStorage) {
			throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
		}
		return origSetItem.call(this, key, value);
	});
}

function seedSessionOnlyAccount(email: string) {
	stubFullLocalStorage();
	return adduser({
		serverurls: {
			api: API,
			cdn: "http://refresh-btns.test",
			gateway: "ws://refresh-btns.test",
			wellknown: "http://refresh-btns.test",
		},
		email,
		token: "session-only-token",
	});
}

function settingsUser() {
	return Object.assign(Object.create(Localuser.prototype), {
		info: {api: API, cdn: "", wellknown: "http://refresh-btns.test"},
		headers: {Authorization: "t"},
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

function stubUserSettings() {
	captureRequests(API + "/users/@me/connections", () => Response.json([]));
	captureRequests(API + "/connections", () => Response.json({github: {enabled: true}}));
	captureRequests(API + "/teams", () => Response.json([]));
	captureRequests(API + "/applications", () => Response.json([]));
	captureRequests(API + "/policies/instance/", () => Response.json({instanceName: "T"}));
	captureRequests(API + "/auth/sessions", () => Response.json({user_sessions: []}));
}

function stubReloadNavigation() {
	vi.spyOn(performance, "getEntriesByType").mockImplementation((type: string) =>
		type === "navigation"
			? ([{type: "reload"} as PerformanceNavigationTiming] as PerformanceEntryList)
			: [],
	);
}

function findButton(label: string): HTMLButtonElement | undefined {
	return [...document.querySelectorAll<HTMLButtonElement>("button")].find(
		(b) => b.textContent?.trim() === label,
	);
}

afterEach(() => {
	vi.restoreAllMocks();
	document.body.replaceChildren();
	document.body.className = "";
	localStorage.clear();
	sessionStorage.removeItem("currentuser");
	resetSettingOverlayForTests();
});

describe("TASK-131 app refresh buttons keep session-only accounts", () => {
	it("pageNav.reload(true) stages session-only accounts and forwards forceGet to reloadPage", () => {
		const u = seedSessionOnlyAccount("forceget@refresh-btns.test");
		const reloadPage = vi.spyOn(pageNav, "reloadPage").mockImplementation(() => {});

		pageNav.reload(true);

		expect(reloadPage).toHaveBeenCalledWith(true);
		expect(JSON.parse(sessionStorage.getItem(ACCOUNT_HANDOFF_KEY)!).users[u.uid]).toBeDefined();
		expect(JSON.parse(sessionStorage.getItem(APP_RELOAD_KEY)!).href).toBe(window.location.href);
	});

	it("Refresh page after an update check reloads through pageNav.reload and keeps session-only accounts once", async () => {
		stubUserSettings();
		vi.spyOn(NotificationSoundManager, "playFromPreferences").mockResolvedValue();
		vi.spyOn(SW, "checkUpdates").mockResolvedValue("updated");
		const u = seedSessionOnlyAccount("update-check@refresh-btns.test");
		const reloadPage = vi.spyOn(pageNav, "reloadPage").mockImplementation(() => {});
		const reload = vi.spyOn(pageNav, "reload");

		await settingsUser().showusersettings();

		const updatesTab = [...document.querySelectorAll<HTMLButtonElement>(".SettingsButton")].find(
			(b) => b.textContent?.trim() === I18n.localuser.updateSettings(),
		);
		expect(updatesTab, "Updates settings tab").toBeDefined();
		updatesTab!.click();

		const checkBtn = findButton(I18n.localuser.CheckUpdate());
		expect(checkBtn, "Check for updates button").toBeDefined();
		checkBtn!.click();

		await vi.waitFor(() => {
			expect(findButton(I18n.localuser.refreshPage())).toBeDefined();
		});
		findButton(I18n.localuser.refreshPage())!.click();

		expect(reload).toHaveBeenCalledOnce();
		expect(reloadPage).toHaveBeenCalledOnce();
		expect(JSON.parse(sessionStorage.getItem(ACCOUNT_HANDOFF_KEY)!).users[u.uid]).toBeDefined();
		expect(JSON.parse(sessionStorage.getItem(APP_RELOAD_KEY)!).href).toBe(window.location.href);

		// Simulate the browser reload completing: session-only account survives this app reload.
		stubReloadNavigation();
		resetSettingOverlayMemoryForTests();
		loadAccountHandoff();
		expect(JSON.parse(readItem("userinfos")!).users[u.uid]).toBeDefined();

		// A subsequent user-initiated reload (no app reload marker) signs the account out.
		resetSettingOverlayMemoryForTests();
		loadAccountHandoff();
		expect(readItem("userinfos")).toBe(localStorage.getItem("userinfos"));
	});

	it("clearWellKnowns still clears instanceinfo and CDN cache before reloading through pageNav.reload(true)", async () => {
		stubUserSettings();
		addInstance("http://refresh-btns.test");
		vi.spyOn(console, "error").mockImplementation(() => {});
		vi.spyOn(NotificationSoundManager, "playFromPreferences").mockResolvedValue();
		localStorage.setItem("instanceinfo", JSON.stringify({stale: true}));
		const u = seedSessionOnlyAccount("clear-cache@refresh-btns.test");

		const order: string[] = [];
		vi.spyOn(SW, "postMessage").mockImplementation(async (msg) => {
			if ((msg as {code?: string})?.code === "clearCdnCache") {
				order.push("clearCdnCache");
				expect(localStorage.getItem("instanceinfo")).toBeNull();
			}
			return undefined as never;
		});
		const reloadPage = vi.spyOn(pageNav, "reloadPage").mockImplementation((forceGet?: boolean) => {
			order.push(`reloadPage:${String(forceGet)}`);
		});
		const reload = vi.spyOn(pageNav, "reload");

		await settingsUser().showusersettings();

		const devTab = [...document.querySelectorAll<HTMLButtonElement>(".SettingsButton")].find(
			(b) => b.textContent?.trim() === I18n.devSettings.name(),
		);
		expect(devTab, "Developer settings tab").toBeDefined();
		devTab!.click();

		const clearBtn = findButton(I18n.devSettings.clearWellKnowns());
		expect(clearBtn, "Re-fetch .well-known records button").toBeDefined();
		clearBtn!.click();

		await vi.waitFor(() => {
			expect(reloadPage).toHaveBeenCalledOnce();
		});

		expect(order).toEqual(["clearCdnCache", "reloadPage:true"]);
		expect(reload).toHaveBeenCalledWith(true);
		expect(localStorage.getItem("instanceinfo")).toBeNull();
		expect(JSON.parse(sessionStorage.getItem(ACCOUNT_HANDOFF_KEY)!).users[u.uid]).toBeDefined();
		expect(JSON.parse(sessionStorage.getItem(APP_RELOAD_KEY)!).href).toBe(window.location.href);

		// Simulate the browser reload completing: session-only account survives.
		stubReloadNavigation();
		resetSettingOverlayMemoryForTests();
		loadAccountHandoff();
		expect(JSON.parse(readItem("userinfos")!).users[u.uid]).toBeDefined();
	});
});
