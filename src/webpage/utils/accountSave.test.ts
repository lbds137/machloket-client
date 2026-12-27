import {afterEach, expect, it, vi} from "vitest";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("../localuser");
const {Specialuser} = await import("./utils.js");

const quota = () => new DOMException("The quota has been exceeded.", "QuotaExceededError");

function makeUser() {
	const json = {
		serverurls: {
			api: "https://account-save.test/api",
			cdn: "https://account-save.test/cdn",
			gateway: "wss://account-save.test/gateway",
			wellknown: "https://account-save.test",
		},
		email: "account-save@example.test",
		token: "old-token",
	};
	// Stored, as adduser leaves it: a session never runs on an account the store (or the
	// overlay) doesn't hold, and a save no longer stores an account that isn't there. (Tests
	// below remove or corrupt the store afterwards — that's their scenario, and afterEach
	// restores whatever the file started with.)
	localStorage.setItem(
		"userinfos",
		JSON.stringify({
			currentuser: null,
			users: {[json.email + json.serverurls.wellknown]: json},
		}),
	);
	return new Specialuser(json);
}

function storedUser(uid: string) {
	return JSON.parse(localStorage.getItem("userinfos")!).users[uid];
}

/** Refuses only the whole-account save (updateLocal deletes the refused window's key from its
 * copy, so its blob is the one without the window key); a fields save that heals to this.uid
 * writes the raw-read shape and keeps the key. Sizing the refusal instead is not an option
 * here: growing localuserStore to shift sizes fires full saves through its proxy setter, and
 * the pin traces its own cascade. Also resets the setting overlay: updateLocal reads through
 * readItem (overlay first), and an earlier test's refused write leaves a stale blob there. */
async function refuseWholeSaveOnly(windowKey: string) {
	const {resetSettingOverlayForTests} = await import("./storage/settingOverlay.js");
	resetSettingOverlayForTests();
	const realSetItem = Storage.prototype.setItem;
	vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
		if (this === localStorage && key === "userinfos" && !value.includes(windowKey)) throw quota();
		return realSetItem.call(this, key, value);
	});
}

const stored = localStorage.getItem("userinfos");
afterEach(() => {
	vi.restoreAllMocks();
	if (stored !== null) localStorage.setItem("userinfos", stored);
	else localStorage.removeItem("userinfos");
});

it("an account save with userinfos gone (another tab cleared site data) is logged, not thrown", () => {
	// READY's saves run after the account was read at boot; a cleared store mid-session is the
	// store's state, not a bug, and throwing it would stop READY.
	vi.spyOn(console, "error").mockImplementation(() => {});
	const user = makeUser();
	localStorage.removeItem("userinfos");
	let saved: boolean | undefined;
	expect(() => (saved = user.tryUpdateLocal())).not.toThrow();
	expect(saved).toBe(false);
});

it.each(["{", "{}"])(
	"an account save with userinfos set to %j is logged as store state, not thrown",
	(corrupt) => {
		const error = vi.spyOn(console, "error").mockImplementation(() => {});
		const user = makeUser();
		localStorage.setItem("userinfos", corrupt);
		let saved: boolean | undefined;
		expect(() => (saved = user.tryUpdateLocal())).not.toThrow();
		expect(saved).toBe(false);
		expect(error).toHaveBeenCalledTimes(1);
	},
);

it("warns when the fallback account-fields save is also refused", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const user = makeUser();
	user.tryUpdateLocal();
	vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
		throw quota();
	});

	user.json.token = "new-token";
	expect(user.tryUpdateLocal()).toBe(false);
	expect(warn).toHaveBeenCalledTimes(1);
});

it("leaves the account absent when another tab removed it from stored users and the full save is refused", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const user = makeUser();
	user.localuserStore.guilds = {g1: {note: "x".repeat(500)}};
	// Another tab logged this account out, leaving stored users empty.
	localStorage.setItem("userinfos", JSON.stringify({users: {}, currentuser: null}));
	const realSetItem = Storage.prototype.setItem;
	vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
		// Refuse only the full save carrying the in-memory localuserStore; a fallback write
		// with an empty localuserStore would fit if saveFieldsQuietly tried to write it.
		if (this === localStorage && value.includes("g1")) throw quota();
		return realSetItem.call(this, key, value);
	});

	user.json.token = "new-token";
	expect(user.tryUpdateLocal()).toBe(false);
	expect(storedUser(user.uid)).toBeUndefined();
	expect(warn).not.toHaveBeenCalled();
});

it("a refreshed token still saves when the store can't take the whole account", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const user = makeUser();
	user.localuserStore.guilds ??= {};
	const storedStore = storedUser(user.uid).localuserStore;
	// Nearly full: the account as stored fits, but nothing may grow it...
	const fits = localStorage.getItem("userinfos")!.length;
	const realSetItem = Storage.prototype.setItem;
	vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
		if (this === localStorage && value.length > fits) throw quota();
		return realSetItem.call(this, key, value);
	});
	// ...and a guild's first perminfo, kept in memory for the session, rides in every later save.
	user.localuserStore.guilds["700"] ??= {channels: {}};

	// READY's auth_token refresh: the token is the same length, so on its own it fits.
	user.json.token = "new-token";
	user.tryUpdateLocal();

	expect(storedUser(user.uid).token).toBe("new-token");
	// The store as last saved stays: this save never writes in-memory store growth (or
	// clobbers a newer store another tab saved).
	expect(storedUser(user.uid).localuserStore).toEqual(storedStore);
});

it("an error that isn't the store's refusal comes out of an account save", () => {
	const user = makeUser();
	vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
		throw new TypeError("not the store");
	});
	expect(() => user.tryUpdateLocal()).toThrow(TypeError);
});

// A large value's save is refused, then the saves that follow it (the account without the
// store's growth, then the account without the value) each get their turn to hit a bug.
it.each([1, 2])(
	"an error that isn't the store's refusal comes out after %i refused saves",
	(refusals) => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		const user = makeUser();
		user.tryUpdateLocal();
		const store = user.localuserStore;
		let calls = 0;
		vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
			if (++calls <= refusals) throw quota();
			throw new TypeError("not the store");
		});
		expect(() => {
			store.big = {note: "x".repeat(20_000)};
		}).toThrow(TypeError);
	},
);

it("a refreshed token still saves when the refused window's key holds a null record", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const user = makeUser();
	const windowKey = "account-save@example.testhttps://window.test";
	// The refused window's key holds the corrupt-store null (F1); the record itself lives at
	// this.uid. There is no stored serverurls/localuserStore to keep at the window key, so
	// the fields save must heal to this.uid like the window-closed branch — not drop the
	// token at the !saved gate (TASK-211).
	localStorage.setItem(
		"userinfos",
		JSON.stringify({
			currentuser: user.uid,
			users: {[windowKey]: null, [user.uid]: JSON.parse(JSON.stringify(user.toJSON()))},
		}),
	);
	const storedStore = storedUser(user.uid).localuserStore;
	await refuseWholeSaveOnly(windowKey);
	user.storeKeyUid = windowKey;
	sessionStorage.setItem("currentuser", windowKey);

	// READY's auth_token refresh: the whole save refuses; the fields save may write.
	user.json.token = "new-token";
	expect(user.tryUpdateLocal()).toBe(false);

	expect(storedUser(user.uid).token).toBe("new-token");
	// The corrupt null is not resurrected or repaired by the fields save.
	expect(JSON.parse(localStorage.getItem("userinfos")!).users[windowKey]).toBeNull();
	// The heal moves the frozen pick with the record, like the window-closed branch.
	expect(sessionStorage.getItem("currentuser")).toBe(user.uid);
	// The store as last saved stays: the heal keeps the STORED localuserStore.
	expect(storedUser(user.uid).localuserStore).toEqual(storedStore);
});

it("the fields save does not propagate a junk shape from the refused window's key", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const user = makeUser();
	const windowKey = "account-save@example.testhttps://window.test";
	// A truthy object without serverurls at the window key passes today's truthiness gate:
	// the save then writes a serverurls-less record over it — the junk shape propagates into
	// a fresh record no boot can construct. The heal must treat it like the null (TASK-211):
	// nothing usable to keep there.
	localStorage.setItem(
		"userinfos",
		JSON.stringify({
			currentuser: user.uid,
			users: {[windowKey]: {}, [user.uid]: JSON.parse(JSON.stringify(user.toJSON()))},
		}),
	);
	await refuseWholeSaveOnly(windowKey);
	user.storeKeyUid = windowKey;

	user.json.token = "new-token";
	expect(user.tryUpdateLocal()).toBe(false);

	const after = JSON.parse(localStorage.getItem("userinfos")!).users;
	// The junk shape is untouched — the fields save healed to this.uid instead.
	expect(after[windowKey]).toEqual({});
	expect(after[user.uid].token).toBe("new-token");
});
