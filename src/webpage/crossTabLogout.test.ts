import {afterAll, beforeEach, expect, it, vi} from "vitest";
import {peekOverlay, resetSettingOverlayForTests} from "./utils/storage/settingOverlay";

// The account store seeds before localuser boots its list from it (the entry's import order).
const WELLKNOWN = "http://xtab.test";
const API = WELLKNOWN + "/api/v9";
const UID_A = "ann@xtab.test" + WELLKNOWN;
const UID_B = "bob@xtab.test" + WELLKNOWN;
const UID_BAD = "bad@xtab.test" + WELLKNOWN;
const UID_CARA = "cara@xtab.test" + WELLKNOWN;

function storedUser(email: string) {
	return {
		email,
		username: email.split("@")[0],
		token: "tok-" + email.split("@")[0],
		serverurls: {
			wellknown: WELLKNOWN,
			api: API,
			cdn: WELLKNOWN + "/cdn",
			gateway: "ws://xtab.test/gateway",
		},
	};
}

function storeValue(users: Record<string, unknown>, currentuser: string | null) {
	return JSON.stringify({users, currentuser});
}

const {Localuser} = await import("./localuser");
const {Specialuser, getBulkUsers} = await import("./utils/utils");

function seedStore(
	users: Record<string, unknown> = {
		[UID_A]: storedUser("ann@xtab.test"),
		[UID_B]: storedUser("bob@xtab.test"),
	},
	currentuser: string | null = UID_A,
) {
	localStorage.setItem("userinfos", storeValue(users, currentuser));
}

function reseedSnapshot() {
	Localuser.users.currentuser = UID_A;
	Localuser.users.users = {
		[UID_A]: new Specialuser(storedUser("ann@xtab.test")),
		[UID_B]: new Specialuser(storedUser("bob@xtab.test")),
	};
}

function readStore(): {currentuser: string | null; users: Record<string, unknown>} {
	return JSON.parse(localStorage.getItem("userinfos")!);
}

function refuseUserinfosWrites() {
	const quota = new DOMException("The quota has been exceeded.", "QuotaExceededError");
	const realSetItem = Storage.prototype.setItem;
	const spy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (
		this: Storage,
		key,
		value,
	) {
		if (this === localStorage && key === "userinfos") throw quota;
		return realSetItem.call(this, key, value);
	});
	return {quota, restore: () => spy.mockRestore()};
}

beforeEach(() => {
	vi.restoreAllMocks();
	resetSettingOverlayForTests();
	localStorage.removeItem("userinfos.unreadable");
	sessionStorage.removeItem("currentuser");
	sessionStorage.removeItem("machloket.sessionAccounts");
	sessionStorage.removeItem("machloket.sessionAccountsBase");
	seedStore();
	reseedSnapshot();
});

afterAll(() => {
	vi.restoreAllMocks();
	localStorage.removeItem("userinfos");
	localStorage.removeItem("userinfos.unreadable");
	sessionStorage.removeItem("machloket.sessionAccounts");
	sessionStorage.removeItem("machloket.sessionAccountsBase");
	sessionStorage.removeItem("currentuser");
});

it("a save never stores an account another tab removed, and its session ends", () => {
	const user = Localuser.users.users[UID_A];
	const endSession = vi.fn();
	user.endSession = endSession;
	// Another tab's removal is already in the store (D8 tombstone alongside the deletion).
	// The save comes out as the store's refusal (tryUpdateLocal reports not-saved behind it),
	// and the session ends.
	localStorage.setItem(
		"userinfos",
		JSON.stringify({
			users: {[UID_B]: storedUser("bob@xtab.test")},
			currentuser: UID_B,
			removals: {[UID_A]: {at: Date.now()}},
		}),
	);
	expect(() => user.updateLocal()).toThrowError(DOMException);
	expect(Object.hasOwn(readStore().users, UID_A)).toBe(false);
	expect(user.removed).toBe(true);
	expect(endSession).toHaveBeenCalledTimes(1);
});

it("an external userinfos change drops removed accounts and ends their sessions", async () => {
	const {handleExternalAccountChange} = await import("./localuser");
	const users = Localuser.users.users;
	const endA = vi.fn();
	users[UID_A].endSession = endA;
	Localuser.users.currentuser = UID_A;
	const result = handleExternalAccountChange(
		users,
		storeValue({[UID_B]: storedUser("bob@xtab.test")}, UID_B),
	);
	expect(result.ended).toEqual([UID_A]);
	expect(endA).toHaveBeenCalledTimes(1);
	expect(Object.hasOwn(Localuser.users.users, UID_A)).toBe(false);
	// The list's default moves to a survivor, by key.
	expect(Localuser.users.currentuser).toBe(UID_B);
});

it("when the removed account was this tab's pick, the page leaves for what is left", async () => {
	const {handleExternalAccountChange} = await import("./localuser");
	sessionStorage.setItem("currentuser", UID_A);
	const gone = handleExternalAccountChange(
		Localuser.users.users,
		storeValue({[UID_B]: storedUser("bob@xtab.test")}, UID_B),
	);
	expect(gone.navigateTo).toBe("/channels/@me");
	// The last account going takes the tab to the login.
	sessionStorage.setItem("currentuser", UID_B);
	const all = handleExternalAccountChange(Localuser.users.users, storeValue({}, null));
	expect(all.navigateTo).toBe("/login");
});

it("a tab running the stored default leaves too when its account is removed", async () => {
	const {handleExternalAccountChange} = await import("./localuser");
	// A tab booted from the stored default carries no pick in sessionStorage.
	sessionStorage.removeItem("currentuser");
	Localuser.users.currentuser = UID_A;
	const result = handleExternalAccountChange(
		Localuser.users.users,
		storeValue({[UID_B]: storedUser("bob@xtab.test")}, UID_B),
	);
	expect(result.ended).toEqual([UID_A]);
	expect(result.navigateTo).toBe("/channels/@me");
});

it("a tab running its own pick stays when the stored default is removed elsewhere", async () => {
	const {handleExternalAccountChange} = await import("./localuser");
	// The tab booted its own pick; its list's default is still the store's as the page loaded it.
	sessionStorage.setItem("currentuser", UID_B);
	Localuser.users.currentuser = UID_A;
	const endB = vi.fn();
	Localuser.users.users[UID_B].endSession = endB;
	const result = handleExternalAccountChange(
		Localuser.users.users,
		storeValue({[UID_B]: storedUser("bob@xtab.test")}, UID_B),
	);
	expect(result.ended).toEqual([UID_A]);
	expect(result.navigateTo).toBeNull();
	expect(sessionStorage.getItem("currentuser")).toBe(UID_B);
	expect(endB).not.toHaveBeenCalled();
	expect(Localuser.users.currentuser).toBe(UID_B);
});

it("a pick that names no account in this tab's list doesn't decide: the tab ran the stored default", async () => {
	const {handleExternalAccountChange} = await import("./localuser");
	// Boot falls back to the stored default when the pick names no account it has.
	sessionStorage.setItem("currentuser", UID_CARA);
	Localuser.users.currentuser = UID_A;
	const result = handleExternalAccountChange(
		Localuser.users.users,
		storeValue({[UID_B]: storedUser("bob@xtab.test")}, UID_B),
	);
	expect(result.ended).toEqual([UID_A]);
	expect(result.navigateTo).toBe("/channels/@me");
});

it("a session-only account survives another tab's ordinary store writes", async () => {
	const {writeAccounts} = await import("./utils/storage/settingOverlay");
	const {quota, restore} = refuseUserinfosWrites();
	// The session-only sign-in: the store refused it, this tab's overlay holds it.
	Localuser.users.users[UID_CARA] = new Specialuser(storedUser("cara@xtab.test"));
	const view = storeValue(
		{
			[UID_A]: storedUser("ann@xtab.test"),
			[UID_B]: storedUser("bob@xtab.test"),
			[UID_CARA]: storedUser("cara@xtab.test"),
		},
		UID_A,
	);
	expect(() => writeAccounts(view)).toThrow(quota);
	restore();
	expect(JSON.parse(peekOverlay("userinfos")!).users[UID_CARA]).toBeDefined();
	// An ordinary READY-style write lands in another tab (the store gains nothing new for
	// cara — it was never stored); its storage event reaches this tab.
	const {handleExternalAccountChange} = await import("./localuser");
	const result = handleExternalAccountChange(
		Localuser.users.users,
		storeValue({[UID_A]: storedUser("ann@xtab.test"), [UID_B]: storedUser("bob@xtab.test")}, UID_B),
	);
	expect(result.ended).toEqual([]);
	expect(JSON.parse(peekOverlay("userinfos")!).users[UID_CARA]).toBeDefined();
});

it("the handoff carries the overlay's base, so an account removed during navigation stays removed", async () => {
	const {loadAccountHandoff} = await import("./utils/storage/settingOverlay");
	// Navigation: the previous page's overlay view and its base ride in sessionStorage, the base
	// in the form the page writes it ("s:" before a stored value).
	const pair = storeValue(
		{[UID_A]: storedUser("ann@xtab.test"), [UID_B]: storedUser("bob@xtab.test")},
		UID_A,
	);
	sessionStorage.setItem("machloket.sessionAccounts", pair);
	sessionStorage.setItem("machloket.sessionAccountsBase", "s:" + pair);
	// The account was removed while the navigation ran.
	localStorage.setItem("userinfos", storeValue({[UID_A]: storedUser("ann@xtab.test")}, UID_A));
	loadAccountHandoff();
	const userB = new Specialuser(storedUser("bob@xtab.test"));
	expect(() => userB.updateLocal()).toThrowError(DOMException);
	expect(Object.hasOwn(readStore().users, UID_B)).toBe(false);
});

it("a fresh sign-in over a quarantined uid drops the kept-aside copy", async () => {
	const {adduser} = await import("./utils/utils");
	localStorage.setItem(
		"userinfos.unreadable",
		JSON.stringify({users: {[UID_A]: {email: "ann@xtab.test", token: "tok"}}}),
	);
	adduser(storedUser("ann@xtab.test"));
	const kept = JSON.parse(localStorage.getItem("userinfos.unreadable")!);
	expect(kept.users[UID_A]).toBeUndefined();
});

it("the wiring: a userinfos storage event scrubs this tab's list; other keys and areas don't", async () => {
	const {handleStorageEvent} = await import("./localuser");
	// Non-live removal: this tab runs B, so the removal of the background account A moves
	// nothing — the wiring returns the change without a navigation target.
	Localuser.users.currentuser = UID_B;
	const hit = handleStorageEvent(
		new StorageEvent("storage", {
			key: "userinfos",
			newValue: storeValue({[UID_B]: storedUser("bob@xtab.test")}, UID_B),
		}),
	);
	expect(hit?.ended).toEqual([UID_A]);
	expect(hit?.navigateTo).toBeNull();
	expect(Object.hasOwn(Localuser.users.users, UID_A)).toBe(false);
	reseedSnapshot();
	seedStore();
	expect(
		handleStorageEvent(new StorageEvent("storage", {key: "somethingElse", newValue: null})),
	).toBeNull();
	expect(Object.hasOwn(Localuser.users.users, UID_A)).toBe(true);
	expect(
		handleStorageEvent(
			new StorageEvent("storage", {
				key: "userinfos",
				newValue: storeValue({}, null),
				storageArea: sessionStorage,
			}),
		),
	).toBeNull();
	expect(Object.hasOwn(Localuser.users.users, UID_A)).toBe(true);
});

// Another tab emptied the whole store (localStorage.clear(), or the browser clearing the site's
// data): the event names no key. The account store went with the rest, as if it alone had been
// removed.
it("a storage event with no key (the store cleared elsewhere) ends every account here", async () => {
	const {handleStorageEvent} = await import("./localuser");
	localStorage.removeItem("userinfos");
	const hit = handleStorageEvent(
		new StorageEvent("storage", {key: null, newValue: null, storageArea: localStorage}),
	);
	expect([...(hit?.ended ?? [])].sort()).toEqual([UID_A, UID_B].sort());
	expect(hit?.navigateTo).toBe("/login");
	expect(Localuser.users.users).toEqual({});
	expect(Localuser.users.currentuser).toBeNull();
});

it("a cleared sessionStorage is not the account store: nobody leaves", async () => {
	const {handleStorageEvent} = await import("./localuser");
	expect(
		handleStorageEvent(
			new StorageEvent("storage", {key: null, newValue: null, storageArea: sessionStorage}),
		),
	).toBeNull();
	expect(Object.keys(Localuser.users.users).sort()).toEqual([UID_A, UID_B].sort());
});

it("the page's one storage listener runs the re-key follower, then the logout handler, then what joined later", async () => {
	const {dispatchStorageEvent, onStorageAfterRekeyFollower} = await import("./utils/utils");
	const order: string[] = [];
	const realGetItem = Storage.prototype.getItem;
	vi.spyOn(Storage.prototype, "getItem").mockImplementation(function (this: Storage, key) {
		// The re-key follower reads the account store fresh on an event, before anything is ended.
		if (this === localStorage && key === "userinfos" && !order.length)
			order.push("re-key follower");
		return realGetItem.call(this, key);
	});
	Localuser.users.users[UID_A].endSession = () => order.push("logout handler");
	Localuser.users.currentuser = UID_B;
	const leave = onStorageAfterRekeyFollower(() => order.push("joined later"));
	const after = storeValue({[UID_B]: storedUser("bob@xtab.test")}, UID_B);
	localStorage.setItem("userinfos", after);
	try {
		dispatchStorageEvent(new StorageEvent("storage", {key: "userinfos", newValue: after}));
	} finally {
		leave();
	}
	expect(order).toEqual(["re-key follower", "logout handler", "joined later"]);
	expect(Object.hasOwn(Localuser.users.users, UID_A)).toBe(false);
});

it("a follower that throws doesn't keep the event from the ones after it", async () => {
	const {dispatchStorageEvent, onStorageAfterRekeyFollower} = await import("./utils/utils");
	const failure = new Error("follower failed");
	const logged = vi.spyOn(console, "error").mockImplementation(() => {});
	const reached = vi.fn();
	const leaveFirst = onStorageAfterRekeyFollower(() => {
		throw failure;
	});
	const leaveSecond = onStorageAfterRekeyFollower(reached);
	try {
		dispatchStorageEvent(new StorageEvent("storage", {key: "theme", newValue: "x"}));
	} finally {
		leaveFirst();
		leaveSecond();
	}
	expect(reached).toHaveBeenCalledTimes(1);
	expect(logged).toHaveBeenCalledWith(failure);
});

it("removal survives a malformed sibling: the stored default skips junk records", async () => {
	seedStore(
		{
			[UID_A]: storedUser("ann@xtab.test"),
			[UID_BAD]: {email: "bad@xtab.test", token: "tok"},
		},
		UID_A,
	);
	const user = Localuser.users.users[UID_A];
	await expect(user.remove()).resolves.toBeUndefined();
	const store = readStore();
	expect(Object.hasOwn(store.users, UID_A)).toBe(false);
	// TASK-212: junk shapes without serverurls are skipped when re-deriving currentuser.
	expect(store.currentuser).toBeNull();
});

it("an unconstructible stored account is kept aside, not dropped", () => {
	seedStore(
		{
			[UID_A]: storedUser("ann@xtab.test"),
			[UID_BAD]: {email: "bad@xtab.test", token: "tok"},
		},
		UID_A,
	);
	const bulk = getBulkUsers();
	expect(Object.hasOwn(bulk.users, UID_BAD)).toBe(false);
	expect(localStorage.getItem("userinfos.unreadable")).not.toBeNull();
	const kept = JSON.parse(localStorage.getItem("userinfos.unreadable")!);
	expect(kept.users[UID_BAD]).toEqual({email: "bad@xtab.test", token: "tok"});
});

// The list is read often (every switcher draw, every save): the copy is written when it would
// change, not on each read that meets the same record.
it("the kept-aside copy is written once for a record, and again only when the record changes", () => {
	const junk = (token: string) => ({
		[UID_A]: storedUser("ann@xtab.test"),
		[UID_BAD]: {email: "bad@xtab.test", token},
	});
	const writes = () => setItem.mock.calls.filter(([key]) => key === "userinfos.unreadable").length;
	seedStore(junk("tok"), UID_A);
	const setItem = vi.spyOn(Storage.prototype, "setItem");
	getBulkUsers();
	expect(writes()).toBe(1);
	getBulkUsers();
	getBulkUsers();
	expect(writes()).toBe(1);

	seedStore(junk("tok-2"), UID_A);
	getBulkUsers();
	expect(writes()).toBe(2);
	expect(JSON.parse(localStorage.getItem("userinfos.unreadable")!).users[UID_BAD].token).toBe(
		"tok-2",
	);
});

it("a quarantined account leaves with its account", async () => {
	localStorage.setItem(
		"userinfos.unreadable",
		JSON.stringify({users: {[UID_A]: {email: "ann@xtab.test", token: "tok"}}}),
	);
	const user = Localuser.users.users[UID_A];
	await user.remove();
	const kept = JSON.parse(localStorage.getItem("userinfos.unreadable")!);
	expect(kept.users[UID_A]).toBeUndefined();
});

it("with the session overlay up, a save can't resurrect an account another tab removed", () => {
	const userB = Localuser.users.users[UID_B];
	const endB = vi.fn();
	userB.endSession = endB;
	// A full store pushes userinfos into this tab's session overlay.
	const {quota, restore} = refuseUserinfosWrites();
	expect(() => userB.updateLocal()).toThrow(quota);
	restore();
	expect(peekOverlay("userinfos")).not.toBeUndefined();
	// Another tab removes B from the store while this tab's view is shadowed: the save is
	// refused as the store's state, never written back.
	localStorage.setItem("userinfos", storeValue({[UID_A]: storedUser("ann@xtab.test")}, UID_A));
	expect(() => userB.updateLocal()).toThrowError(DOMException);
	expect(Object.hasOwn(readStore().users, UID_B)).toBe(false);
	expect(userB.removed).toBe(true);
	expect(endB).toHaveBeenCalledTimes(1);
	// A kept account still saves through the shadow, and a landed write lifts it — without
	// carrying the removed account's corpse back into the store.
	const userA = Localuser.users.users[UID_A];
	userA.updateLocal();
	expect(Object.hasOwn(readStore().users, UID_A)).toBe(true);
	expect(Object.hasOwn(readStore().users, UID_B)).toBe(false);
	expect(peekOverlay("userinfos")).toBeUndefined();
});

it("a session-only account (a refused sign-in) keeps saving into the overlay", async () => {
	const {adduser} = await import("./utils/utils");
	const {quota} = refuseUserinfosWrites();
	// The sign-in's insert is refused: the store never held the account, the overlay does.
	const added = adduser(storedUser("cara@xtab.test"));
	expect(peekOverlay("userinfos")).not.toBeUndefined();
	expect(JSON.parse(peekOverlay("userinfos")!).users[added.uid]).toBeDefined();
	expect(Object.hasOwn(readStore().users, added.uid)).toBe(false);
	// And the next save of the session-only account still goes to the overlay, not the floor.
	expect(() => added.updateLocal()).toThrow(quota);
	expect(JSON.parse(peekOverlay("userinfos")!).users[added.uid].username).toBe("cara");
	expect(added.removed).toBe(false);
});

it("with a session-only account in the overlay, rebasing on a cross-tab logout still ends the removed stored account", async () => {
	const {adduser, handleRekeyStorageEvent} = await import("./utils/utils");
	const {handleStorageEvent} = await import("./localuser");
	const {restore} = refuseUserinfosWrites();
	const sessionUser = adduser(storedUser("cara@xtab.test"));
	restore();
	Localuser.users.users[sessionUser.uid] = sessionUser;
	const endA = vi.fn();
	const endSession = vi.fn();
	Localuser.users.users[UID_A].endSession = endA;
	sessionUser.endSession = endSession;
	Localuser.users.currentuser = UID_B;

	// Another tab logs out stored account A, leaving B on disk. Production runs
	// handleRekeyStorageEvent (which calls readStoredAccounts -> rebaseAccountsOverlay)
	// before handleStorageEvent: A must still be ended while session-only Cara stays live.
	const after = storeValue({[UID_B]: storedUser("bob@xtab.test")}, UID_B);
	localStorage.setItem("userinfos", after);
	const ev = new StorageEvent("storage", {key: "userinfos", newValue: after});
	handleRekeyStorageEvent(ev);
	const hit = handleStorageEvent(ev);

	expect(hit?.ended).toEqual([UID_A]);
	expect(endA).toHaveBeenCalledTimes(1);
	expect(endSession).not.toHaveBeenCalled();
	expect(Object.hasOwn(Localuser.users.users, sessionUser.uid)).toBe(true);
});

it("handleExternalAccountChange leaves a re-keyed account (in rekeys, not tombstoned) for the D3 follower", async () => {
	const {handleExternalAccountChange} = await import("./localuser");
	const endA = vi.fn();
	Localuser.users.users[UID_A].endSession = endA;
	Localuser.users.currentuser = UID_A;
	const movedUid = "ann@xtab.testhttps://moved.xtab.test";
	const rekeyedStore = JSON.stringify({
		currentuser: movedUid,
		users: {
			[movedUid]: {
				...storedUser("ann@xtab.test"),
				serverurls: {
					api: "https://moved.xtab.test/api/v9",
					cdn: "https://moved.xtab.test/cdn",
					gateway: "wss://moved.xtab.test/gateway",
					wellknown: "https://moved.xtab.test",
				},
			},
			[UID_B]: storedUser("bob@xtab.test"),
		},
		rekeys: {
			[UID_A]: {
				to: movedUid,
				serverurls: {
					api: "https://moved.xtab.test/api/v9",
					cdn: "https://moved.xtab.test/cdn",
					gateway: "wss://moved.xtab.test/gateway",
					wellknown: "https://moved.xtab.test",
				},
				token: "tok-ann@xtab.test",
				at: Date.now(),
			},
		},
	});

	const result = handleExternalAccountChange(Localuser.users.users, rekeyedStore);
	expect(result.ended).toEqual([]);
	expect(result.navigateTo).toBeNull();
	expect(endA).not.toHaveBeenCalled();
	expect(Localuser.users.users[UID_A].removed).toBe(false);
});
