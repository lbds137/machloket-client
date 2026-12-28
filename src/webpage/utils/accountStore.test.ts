import {afterEach, beforeEach, expect, it, vi} from "vitest";
import {addInstance, captureRequests} from "../test/setup.js";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
const {Localuser} = await import("../localuser.js");
const {Dialog} = await import("../settings.js");
const {I18n} = await import("../i18n.js");
const {adduser, bootAccountId, getBulkUsers, getDefaultInstanceUrl, instancefetch, Specialuser} =
	await import("./utils.js");
const {
	ACCOUNT_HANDOFF_KEY,
	ACCOUNT_NOTIFIED_KEY,
	carryAccountsAcrossNavigation,
	hasAccountHandoff,
	loadAccountHandoff,
	markAccountSessionNotified,
	notifyAccountKeptForSession,
	readItem,
	resetSettingOverlayForTests,
	resetSettingOverlayMemoryForTests,
	saveAccounts,
	saveSetting,
	writeAccounts,
} = await import("./storage/settingOverlay.js");
const {recoveryInstance} = await import("../recover.js");
const {CLOSING} = await import("./layers.js");

const HANDOFF_KEY = ACCOUNT_HANDOFF_KEY;

const ACCOUNT_NOT_SAVED_COPY =
	"Signed in for this session only: this browser's storage for Machloket is full, so you'll need to sign in again after a reload.";
const SETTING_NOT_SAVED_COPY =
	"Couldn't save this setting: this browser's storage for Machloket is full. It applies until you reload.";

const quota = () => new DOMException("The quota has been exceeded.", "QuotaExceededError");

function account(email: string) {
	const base = "http://acct.test";
	return {
		serverurls: {
			api: base + "/api/v9",
			cdn: base,
			gateway: "ws://acct.test",
			wellknown: base,
		},
		email,
		token: "fake-token-" + email,
		loggedin: true,
	};
}

function stubFullLocalStorage() {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const realSetItem = Storage.prototype.setItem;
	return vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (
		this: Storage,
		key: string,
		value: string,
	) {
		if (this === localStorage) throw quota();
		return realSetItem.call(this, key, value);
	});
}

function dialogTexts(): string[] {
	return [...document.querySelectorAll(`.background:not(${CLOSING}) .dialogModal`)].map(
		(el) => el.textContent ?? "",
	);
}

async function flushAsyncDialog() {
	await new Promise((r) => setTimeout(r, 30));
}

const initialUserinfos = localStorage.getItem("userinfos");

beforeEach(() => {
	if (initialUserinfos !== null) localStorage.setItem("userinfos", initialUserinfos);
	else localStorage.removeItem("userinfos");
	localStorage.removeItem("userinfos.unreadable");
	localStorage.removeItem("instanceinfo");
	sessionStorage.removeItem("currentuser");
	resetSettingOverlayForTests();
	document.querySelectorAll(".background").forEach((el) => el.remove());
});

afterEach(() => {
	vi.restoreAllMocks();
	if (initialUserinfos !== null) localStorage.setItem("userinfos", initialUserinfos);
	else localStorage.removeItem("userinfos");
	localStorage.removeItem("userinfos.unreadable");
	localStorage.removeItem("instanceinfo");
	sessionStorage.removeItem("currentuser");
	resetSettingOverlayForTests();
	document.querySelectorAll(".background").forEach((el) => el.remove());
});

it.each(["{", "42", "{}"])(
	"getBulkUsers() with userinfos %j doesn't throw and returns empty users",
	(corrupt) => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		localStorage.setItem("userinfos", corrupt);

		let result: {users?: Record<string, unknown>} | undefined;
		expect(() => {
			result = getBulkUsers();
		}).not.toThrow();
		expect(result?.users).toEqual({});
		expect(warn).toHaveBeenCalledWith("userinfos store is unreadable, reading as signed out");
	},
);

it("TASK-66: getBulkUsers() when userinfos is absent (signed-out full store) does not falsely warn unreadable", () => {
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	localStorage.removeItem("userinfos");

	const result = getBulkUsers();
	expect(result.users).toEqual({});
	expect(warn).not.toHaveBeenCalledWith("userinfos store is unreadable, reading as signed out");
});

it("a refused adduser keeps the account in the session overlay and shows one Dialog", async () => {
	stubFullLocalStorage();

	let u: InstanceType<typeof Specialuser> | undefined;
	expect(() => {
		u = adduser(account("a@example.test"));
	}).not.toThrow();
	expect(getBulkUsers().users[u!.uid]).toBeDefined();
	expect(sessionStorage.getItem("currentuser")).toBe(u!.uid);

	await vi.waitFor(() => {
		expect(dialogTexts()).toEqual([ACCOUNT_NOT_SAVED_COPY]);
	});

	expect(() => adduser(account("b@example.test"))).not.toThrow();
	await flushAsyncDialog();
	expect(dialogTexts()).toEqual([ACCOUNT_NOT_SAVED_COPY]);
});

it("account and setting dialogs are independent in the same session", async () => {
	stubFullLocalStorage();

	expect(() => adduser(account("a@example.test"))).not.toThrow();
	expect(() => saveSetting("userPreferences", "{}")).not.toThrow();

	await vi.waitFor(() => {
		expect(dialogTexts()).toEqual([ACCOUNT_NOT_SAVED_COPY, SETTING_NOT_SAVED_COPY]);
	});
});

it("carryAccountsAcrossNavigation writes the overlay to sessionStorage only when non-empty", () => {
	carryAccountsAcrossNavigation();
	expect(sessionStorage.getItem(HANDOFF_KEY)).toBeNull();

	stubFullLocalStorage();
	expect(() => adduser(account("a@example.test"))).not.toThrow();
	carryAccountsAcrossNavigation();

	expect(sessionStorage.getItem(HANDOFF_KEY)).toBe(readItem("userinfos"));
	expect(sessionStorage.getItem(HANDOFF_KEY)).not.toBeNull();
});

it("handoff lifecycle consumes the hand-off at module load, and the boot's Dialog shows once per account", async () => {
	const u = new Specialuser(account("handoff@example.test"));
	const payload = JSON.stringify({
		currentuser: u.uid,
		users: {[u.uid]: u.toJSON()},
		preferences: {notifications: false, notisound: "three"},
	});
	sessionStorage.setItem(HANDOFF_KEY, payload);

	loadAccountHandoff();
	expect(sessionStorage.getItem(HANDOFF_KEY)).toBeNull();
	expect(getBulkUsers().users[u.uid]).toBeDefined();

	expect(hasAccountHandoff()).toBe(true);
	await flushAsyncDialog();
	expect(dialogTexts()).toEqual([]);

	notifyAccountKeptForSession(u.uid);
	expect(JSON.parse(sessionStorage.getItem(ACCOUNT_NOTIFIED_KEY)!)).toEqual([u.uid]);
	await vi.waitFor(() => {
		expect(dialogTexts()).toEqual([ACCOUNT_NOT_SAVED_COPY]);
	});

	expect(hasAccountHandoff()).toBe(true);
	notifyAccountKeptForSession(u.uid);
	await flushAsyncDialog();
	expect(dialogTexts()).toEqual([ACCOUNT_NOT_SAVED_COPY]);
});

it("PR #499: a second session-only account signed in after the first still gets its Dialog", async () => {
	const a = new Specialuser(account("first-session@example.test"));
	const b = new Specialuser(account("second-session@example.test"));

	notifyAccountKeptForSession(a.uid);
	await vi.waitFor(() => {
		expect(dialogTexts()).toEqual([ACCOUNT_NOT_SAVED_COPY]);
	});

	// Simulate navigating to /channels/@me for a second session-only account B: fresh document
	// clears in-memory notifiedThisSession while sessionStorage still holds [a.uid].
	resetSettingOverlayMemoryForTests();
	document.querySelectorAll(".background").forEach((el) => el.remove());

	notifyAccountKeptForSession(b.uid);
	await vi.waitFor(() => {
		expect(dialogTexts()).toEqual([ACCOUNT_NOT_SAVED_COPY]);
	});
	expect(JSON.parse(sessionStorage.getItem(ACCOUNT_NOTIFIED_KEY)!)).toEqual([a.uid, b.uid]);

	// Returning to either A or B in a fresh document shows no duplicate Dialog.
	resetSettingOverlayMemoryForTests();
	document.querySelectorAll(".background").forEach((el) => el.remove());
	notifyAccountKeptForSession(a.uid);
	notifyAccountKeptForSession(b.uid);
	await flushAsyncDialog();
	expect(dialogTexts()).toEqual([]);
});

it("TASK-130: markAccountSessionNotified persists the uid across Back/Forward and reload clears it", async () => {
	stubFullLocalStorage();
	let u!: InstanceType<typeof Specialuser>;
	expect(() => {
		u = adduser(account("inline@example.test"));
	}).not.toThrow();
	await vi.waitFor(() => {
		expect(dialogTexts()).toEqual([ACCOUNT_NOT_SAVED_COPY]);
	});
	expect(sessionStorage.getItem(ACCOUNT_NOTIFIED_KEY)).toBeNull();

	markAccountSessionNotified(u.uid);
	expect(JSON.parse(sessionStorage.getItem(ACCOUNT_NOTIFIED_KEY)!)).toEqual([u.uid]);

	// Simulates a Back/Forward navigation to a fresh document where in-memory notifiedThisSession
	// is empty but sessionStorage still holds the uid.
	resetSettingOverlayMemoryForTests();
	document.querySelectorAll(".background").forEach((el) => el.remove());

	notifyAccountKeptForSession(u.uid);
	await flushAsyncDialog();
	expect(dialogTexts()).toEqual([]);

	// A real reload clears ACCOUNT_NOTIFIED_KEY even when no hand-off key is present.
	vi.spyOn(performance, "getEntriesByType").mockImplementation((type: string) =>
		type === "navigation"
			? ([{type: "reload"} as PerformanceNavigationTiming] as PerformanceEntryList)
			: [],
	);
	loadAccountHandoff();
	expect(sessionStorage.getItem(ACCOUNT_NOTIFIED_KEY)).toBeNull();
});

it("PR #499: bfcache drop resets notifiedThisSession so a new session-only sign-in shows its Dialog", async () => {
	stubFullLocalStorage();
	adduser(account("before-drop@example.test"));
	await vi.waitFor(() => {
		expect(dialogTexts()).toEqual([ACCOUNT_NOT_SAVED_COPY]);
	});
	document.querySelectorAll(".background").forEach((el) => el.remove());

	// Another page reloaded and dropped the hand-off; this page restores from bfcache.
	sessionStorage.removeItem(HANDOFF_KEY);
	window.dispatchEvent(new PageTransitionEvent("pageshow", {persisted: true}));

	// A subsequent session-only sign-in on this restored document notifies again.
	adduser(account("after-drop@example.test"));
	await vi.waitFor(() => {
		expect(dialogTexts()).toEqual([ACCOUNT_NOT_SAVED_COPY]);
	});
});

it("TASK-375: late bfcache carry restores notifiedThisSession so a second sign-in does not show a duplicate Dialog", async () => {
	stubFullLocalStorage();
	const u = adduser(account("before-late@example.test"));
	await vi.waitFor(() => {
		expect(dialogTexts()).toEqual([ACCOUNT_NOT_SAVED_COPY]);
	});
	document.querySelectorAll(".background").forEach((el) => el.remove());

	// Chromium bfcache ordering: pageshow sees null, then outgoing pagehide writes the carry.
	sessionStorage.removeItem(HANDOFF_KEY);
	window.dispatchEvent(new PageTransitionEvent("pageshow", {persisted: true}));
	const at = String(Date.now());
	sessionStorage.setItem(
		HANDOFF_KEY,
		JSON.stringify({currentuser: u.uid, users: {[u.uid]: account("before-late@example.test")}}),
	);
	sessionStorage.setItem("machloket.sessionAccountsBase", "n");
	sessionStorage.setItem("machloket.sessionAccountsAt", at);
	window.dispatchEvent(
		new StorageEvent("storage", {
			key: "machloket.sessionAccountsAt",
			newValue: at,
			storageArea: sessionStorage,
		}),
	);

	// Signing in as another session-only account on the recovered document must not re-open Dialog.
	adduser(account("second-after-late@example.test"));
	await flushAsyncDialog();
	expect(dialogTexts()).toEqual([]);
});

it("TASK-399: expired late bfcache carry keeps notifiedThisSession cleared so a later sign-in shows one Dialog", async () => {
	stubFullLocalStorage();
	const u = adduser(account("before-expired-late@example.test"));
	await vi.waitFor(() => {
		expect(dialogTexts()).toEqual([ACCOUNT_NOT_SAVED_COPY]);
	});
	document.querySelectorAll(".background").forEach((el) => el.remove());

	// Chromium bfcache ordering: pageshow sees null, then an expired late carry arrives.
	sessionStorage.removeItem(HANDOFF_KEY);
	window.dispatchEvent(new PageTransitionEvent("pageshow", {persisted: true}));
	const staleAt = String(Date.now() - 60_000);
	sessionStorage.setItem(
		HANDOFF_KEY,
		JSON.stringify({
			currentuser: u.uid,
			users: {[u.uid]: account("before-expired-late@example.test")},
		}),
	);
	sessionStorage.setItem("machloket.sessionAccountsBase", "n");
	sessionStorage.setItem("machloket.sessionAccountsAt", staleAt);
	window.dispatchEvent(
		new StorageEvent("storage", {
			key: "machloket.sessionAccountsAt",
			newValue: staleAt,
			storageArea: sessionStorage,
		}),
	);

	// Expired carry dropped: a later session-only sign-in must show exactly one Dialog.
	adduser(account("after-expired-late@example.test"));
	await vi.waitFor(() => {
		expect(dialogTexts()).toEqual([ACCOUNT_NOT_SAVED_COPY]);
	});
});

it("PR #499 r3: markAccountSessionNotified after Dialog settlement does not roll back on a later chunk-load failure", async () => {
	stubFullLocalStorage();
	let a!: InstanceType<typeof Specialuser>;
	expect(() => {
		a = adduser(account("settled-notify@example.test"));
	}).not.toThrow();
	await vi.waitFor(() => {
		expect(dialogTexts()).toEqual([ACCOUNT_NOT_SAVED_COPY]);
	});

	// Dialog promise already settled; marking A persisted now has no in-flight notifyOnce to clear it.
	markAccountSessionNotified(a.uid);
	expect(JSON.parse(sessionStorage.getItem(ACCOUNT_NOTIFIED_KEY)!)).toEqual([a.uid]);
	document.querySelectorAll(".background").forEach((el) => el.remove());

	// Drop the overlay via bfcache restore with no hand-off so notifiedThisSession resets.
	window.dispatchEvent(new PageTransitionEvent("pageshow", {persisted: true}));

	// A later notifyAccountKeptForSession(b.uid) fails to load the dialog chunk.
	const b = new Specialuser(account("later-fail@example.test"));
	const origDone = I18n.done;
	const failedDone = Promise.reject(new Error("simulated chunk failure"));
	failedDone.catch(() => {});
	I18n.done = failedDone;
	try {
		notifyAccountKeptForSession(b.uid);
		await flushAsyncDialog();
	} finally {
		I18n.done = origDone;
	}

	// b.uid rolls back because its notifyOnce failed, but A's already-settled notification stays.
	const stored = sessionStorage.getItem(ACCOUNT_NOTIFIED_KEY);
	expect(stored ? JSON.parse(stored) : []).toEqual([a.uid]);
});

it("writeAccounts updates a pending handoff on refusal and removes it when a write lands", () => {
	const initial = JSON.stringify({currentuser: null, users: {}});
	sessionStorage.setItem(HANDOFF_KEY, initial);
	loadAccountHandoff();
	carryAccountsAcrossNavigation();

	const setItemSpy = stubFullLocalStorage();
	const refusedValue = JSON.stringify({currentuser: "u1", users: {}});
	expect(() => writeAccounts(refusedValue)).toThrow(DOMException);
	expect(sessionStorage.getItem(HANDOFF_KEY)).toBe(refusedValue);
	expect(readItem("userinfos")).toBe(refusedValue);

	setItemSpy.mockRestore();
	const landedValue = JSON.stringify({currentuser: "u2", users: {}});
	expect(() => writeAccounts(landedValue)).not.toThrow();
	expect(sessionStorage.getItem(HANDOFF_KEY)).toBeNull();

	const direct = JSON.stringify({currentuser: "u3", users: {}});
	localStorage.setItem("userinfos", direct);
	expect(readItem("userinfos")).toBe(direct);
});

it("tryUpdateLocal on a refused store updates the overlay and pending handoff", () => {
	stubFullLocalStorage();

	let u!: InstanceType<typeof Specialuser>;
	expect(() => {
		u = adduser(account("session@example.test"));
	}).not.toThrow();
	carryAccountsAcrossNavigation();

	u.username = "SessionAlice";
	expect(getBulkUsers().users[u.uid].username).toBe("SessionAlice");
	expect(JSON.parse(readItem("userinfos")!).users[u.uid].username).toBe("SessionAlice");
	expect(JSON.parse(sessionStorage.getItem(HANDOFF_KEY)!).users[u.uid].username).toBe(
		"SessionAlice",
	);
});

it("quiet account writes do not throw or show a Dialog when refused", async () => {
	const u = adduser(account("quiet@example.test"));
	stubFullLocalStorage();

	expect(saveAccounts(JSON.stringify({currentuser: null, users: {}}))).toBe(false);
	await expect(u.remove()).resolves.toBeUndefined();

	captureRequests("http://ping-quiet.test/api/v9/ping", () =>
		Response.json({instance: {name: "QuietHome"}}),
	);
	const lu = Object.assign(Object.create(Localuser.prototype), {
		info: {api: "http://ping-quiet.test/api/v9", wellknown: "http://ping-quiet.test"},
		headers: {},
		instancePing: {name: "Unknown"},
	}) as InstanceType<typeof Localuser>;
	vi.spyOn(lu, "pageTitle").mockImplementation(() => {});

	await expect(lu.pingEndpoint()).resolves.toBeUndefined();
	expect(lu.instancePing.name).toBe("QuietHome");

	await flushAsyncDialog();
	expect(dialogTexts()).toEqual([]);
});

it("remove() re-derives currentuser past a corrupt first record", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const real = new Specialuser(account("remove-real@example.test"));
	localStorage.setItem(
		"userinfos",
		JSON.stringify({
			currentuser: "leaving@example.testhttp://acct.test",
			users: {
				"junk-key": {email: "junk@example.test"},
				[real.uid]: JSON.parse(JSON.stringify(real.toJSON())),
			},
		}),
	);
	const leaving = new Specialuser(account("leaving@example.test"));
	sessionStorage.setItem("currentuser", leaving.uid);
	// The logged-out account is the current one, so remove() re-derives the pointer from the
	// remaining records: a truthy object without serverurls is not an account (TASK-212) —
	// the re-derivation must skip it instead of throwing out of the logout.
	await expect(leaving.remove()).resolves.toBeUndefined();
	expect(JSON.parse(localStorage.getItem("userinfos")!).currentuser).toBe(real.uid);
});

it("remove() re-derivation skips a null first record too", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const real = new Specialuser(account("remove-real2@example.test"));
	localStorage.setItem(
		"userinfos",
		JSON.stringify({
			currentuser: "leaving@example.testhttp://acct.test",
			users: {"junk-key": null, [real.uid]: JSON.parse(JSON.stringify(real.toJSON()))},
		}),
	);
	const leaving = new Specialuser(account("leaving@example.test"));
	sessionStorage.setItem("currentuser", leaving.uid);
	// A null is not an account either: today's truthiness check points currentuser at it
	// (null), losing the real record that sits behind it.
	await expect(leaving.remove()).resolves.toBeUndefined();
	expect(JSON.parse(localStorage.getItem("userinfos")!).currentuser).toBe(real.uid);
});

it("remove() and pingEndpoint on an unreadable store skip writing and keep the corrupt string", async () => {
	vi.spyOn(console, "warn").mockImplementation(() => {});
	localStorage.setItem("userinfos", "{");

	const u = new Specialuser(account("remove@example.test"));
	sessionStorage.setItem("currentuser", u.uid);
	await expect(u.remove()).resolves.toBeUndefined();
	expect(sessionStorage.getItem("currentuser")).toBeNull();
	expect(localStorage.getItem("userinfos")).toBe("{");

	captureRequests("http://ping-corrupt.test/api/v9/ping", () =>
		Response.json({instance: {name: "CorruptHome"}}),
	);
	const lu = Object.assign(Object.create(Localuser.prototype), {
		info: {api: "http://ping-corrupt.test/api/v9", wellknown: "http://ping-corrupt.test"},
		headers: {},
		instancePing: {name: "Unknown"},
	}) as InstanceType<typeof Localuser>;
	vi.spyOn(lu, "pageTitle").mockImplementation(() => {});

	await expect(lu.pingEndpoint()).resolves.toBeUndefined();
	expect(lu.instancePing.name).toBe("CorruptHome");
	expect(localStorage.getItem("userinfos")).toBe("{");
});

it("adduser on an unreadable store keeps the raw value under userinfos.unreadable and starts fresh", () => {
	localStorage.setItem("userinfos", "{corrupt-accounts");

	let u!: InstanceType<typeof Specialuser>;
	expect(() => {
		u = adduser(account("fresh@example.test"));
	}).not.toThrow();

	expect(localStorage.getItem("userinfos.unreadable")).toBe("{corrupt-accounts");
	expect(Object.keys(getBulkUsers().users)).toEqual([u.uid]);
});

it("adduser on an unreadable, near-full store saves the account before the raw copy", () => {
	localStorage.setItem("userinfos", "{corrupt-accounts");
	vi.spyOn(console, "error").mockImplementation(() => {});
	// Room for one more write: whichever lands first fills the store.
	let room = 1;
	const realSetItem = Storage.prototype.setItem;
	vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (
		this: Storage,
		key: string,
		value: string,
	) {
		if (this === localStorage && room-- <= 0) throw quota();
		return realSetItem.call(this, key, value);
	});

	const u = adduser(account("first@example.test"));

	const raw = localStorage.getItem("userinfos");
	expect(raw, "the account list was not saved").not.toBe("{corrupt-accounts");
	expect(Object.keys((JSON.parse(raw!) as {users: object}).users)).toEqual([u.uid]);
});

it("InstancePicker still calls onchange with the urls when the instanceinfo write is refused", async () => {
	addInstance("http://picked-full.test", 0);
	stubFullLocalStorage();

	const onchange = vi.fn();
	const picker = new Dialog("").options.addInstancePicker(onchange, {instance: ""});
	picker.input.value = "http://picked-full.test";
	await expect(picker.validate()).resolves.toBeUndefined();

	expect(onchange).toHaveBeenCalledTimes(1);
	expect(onchange.mock.calls[0][0].api).toBe("http://picked-full.test/api/v9");
});

it("recoveryInstance falls back to the default instance when instanceinfo is corrupt", async () => {
	await instancefetch;
	const defaultUrl = getDefaultInstanceUrl()!;
	addInstance(defaultUrl, 0);
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	localStorage.setItem("instanceinfo", "{corrupt");

	const resolved = await recoveryInstance();

	expect(resolved?.api).toBe(defaultUrl + "/api/v9");
	expect(warn).toHaveBeenCalled();
});

it("after a reload drops a session-only sign-in, boot picks the stored default account", () => {
	// The session-only account A is gone after the reload, but this tab still names it as its
	// pick; the stored default B must boot, not the login form.
	sessionStorage.setItem("currentuser", "a@example.testhttp://acct.test");
	const stored = {
		currentuser: "b@example.testhttp://acct.test",
		users: {"b@example.testhttp://acct.test": {}},
	};

	expect(bootAccountId(stored)).toBe("b@example.testhttp://acct.test");
});

it("boot keeps this tab's pick while that account exists", () => {
	sessionStorage.setItem("currentuser", "a@example.testhttp://acct.test");
	const stored = {
		currentuser: "b@example.testhttp://acct.test",
		users: {"a@example.testhttp://acct.test": {}, "b@example.testhttp://acct.test": {}},
	};

	expect(bootAccountId(stored)).toBe("a@example.testhttp://acct.test");
});

it("boot skips a pick that was invalidated (logged out) and boots the next valid account", () => {
	sessionStorage.setItem("currentuser", "a@example.testhttp://acct.test");
	const stored = {
		currentuser: "b@example.testhttp://acct.test",
		users: {
			"a@example.testhttp://acct.test": {loggedin: false},
			"b@example.testhttp://acct.test": {},
		},
	};

	expect(bootAccountId(stored)).toBe("b@example.testhttp://acct.test");
});
