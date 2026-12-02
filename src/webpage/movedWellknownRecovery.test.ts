import {afterEach, expect, it, vi} from "vitest";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("./localuser");
const {gatewayUser} = await import("./test/gateway.js");
const {Specialuser, getStringURLMap, readStoredAccounts, rekeyStoredUsers} =
	await import("./utils/utils.js");
const {addInstance} = await import("./test/setup.js");

const quota = () => new DOMException("The quota has been exceeded.", "QuotaExceededError");

/** An account whose instance home is `https://old.test` — the domain a recovery moves it off. */
function makeAccount() {
	return new Specialuser({
		serverurls: {
			api: "https://old.test/api",
			cdn: "https://old.test/cdn",
			gateway: "wss://old.test/gateway",
			wellknown: "https://old.test",
		},
		email: "rekey@example.test",
		token: "t1",
	});
}

/** The moved instance's URLs as a recovery resolves them: no `/v9` fold yet, no normalization. */
function movedUrls() {
	return {
		api: "https://moved.test/api",
		cdn: "https://moved.test/cdn",
		gateway: "wss://moved.test/gateway",
		wellknown: "https://moved.test",
	};
}

/** A Localuser whose bad-domain recovery (socketClosed's case 3) runs for real. */
function recoveryUser(suser: InstanceType<typeof Specialuser>) {
	const user = gatewayUser();
	Object.assign(user, {
		// 2, not 3: endConnectionMeasure answers false (not a good connection), and the close
		// path's backoff increment moves 2 -> 3 before the recovery switch.
		errorBackoff: 2,
		swapped: false,
		initwebsocket: vi.fn(async () => {}),
		loaduser: vi.fn(),
		unload: vi.fn(),
		stopHeartbeat: vi.fn(),
		endConnectionMeasure: () => false,
		userinfo: suser,
		info: suser.serverurls,
	});
	return user;
}

/** The loading-screen elements socketClosed touches; this harness builds no DOM. */
function fakeElement() {
	return {
		classList: {add() {}, remove() {}},
		innerHTML: "",
		textContent: "",
		append() {},
	} as unknown as HTMLElement;
}

const storedUserinfos = localStorage.getItem("userinfos");
afterEach(() => {
	vi.restoreAllMocks();
	getStringURLMap().delete("https://old.test");
	if (storedUserinfos !== null) localStorage.setItem("userinfos", storedUserinfos);
	else localStorage.removeItem("userinfos");
});

it("a recovery that moves the wellknown re-keys the stored record (no duplicate after reload)", async () => {
	vi.spyOn(document, "getElementById").mockImplementation(() => fakeElement());
	// The instance list maps the old home at the moved one, so discovery from the stored
	// wellknown resolves the moved instance's URLs (`wellknown: "https://moved.test"`).
	getStringURLMap().set("https://old.test", "https://moved.test");
	addInstance("https://moved.test");

	const suser = makeAccount();
	localStorage.setItem("userinfos", JSON.stringify({currentuser: null, users: {}}));
	suser.tryUpdateLocal();

	const user = recoveryUser(suser);
	await user.socketClosed(undefined, 4000);
	// The trailing reconnect timer is not what's under test; a swapped account stops it.
	user.swapped = true;

	// The deferred write a later READY save would do (a refreshed token): today it persists
	// under the OLD uid with the NEW wellknown inside — the duplicate-in-waiting.
	suser.json.token = "t2";
	suser.tryUpdateLocal();

	const users = readStoredAccounts()!.users;
	expect(Object.keys(users)).toHaveLength(1);
	const [[key, record]] = Object.entries(users);
	// (a) A reload recomputes the uid from the record's stored wellknown: it must name the
	// key the record actually sits under.
	expect(new Specialuser(record).uid).toBe(key);

	// (b) That reload's next save lands on the same record, not a second one.
	const reloaded = new Specialuser(record);
	reloaded.json.token = "t3";
	reloaded.tryUpdateLocal();
	expect(Object.keys(readStoredAccounts()!.users)).toHaveLength(1);
});

it("adoption re-keys the record under the moved wellknown and moves the account's identity", () => {
	const suser = makeAccount();
	const oldUid = suser.uid;
	localStorage.setItem("userinfos", JSON.stringify({currentuser: oldUid, users: {}}));
	suser.tryUpdateLocal();

	expect(suser.adoptMovedInstanceUrls(movedUrls())).toBe(true);

	const info = readStoredAccounts()!;
	const newUid = "rekey@example.testhttps://moved.test";
	expect(Object.keys(info.users)).toEqual([newUid]);
	expect(info.users[oldUid]).toBeUndefined();
	// Identity moved: this session's uid names the new key, and currentuser followed it.
	expect(suser.uid).toBe(newUid);
	expect(info.currentuser).toBe(newUid);
	expect(info.users[newUid].serverurls.wellknown).toBe("https://moved.test");
	// #243(1): recovery-time normalization — the api carries /v9 in the record at once.
	expect(info.users[newUid].serverurls.api).toBe("https://moved.test/api/v9");

	// A later READY write (a refreshed token) lands on the same single record.
	suser.json.token = "t2";
	suser.tryUpdateLocal();
	expect(Object.keys(readStoredAccounts()!.users)).toEqual([newUid]);
	expect(readStoredAccounts()!.users[newUid].token).toBe("t2");
});

it("a same-wellknown recovery keeps the key and only normalizes the URLs", () => {
	const suser = makeAccount();
	localStorage.setItem("userinfos", JSON.stringify({currentuser: null, users: {}}));
	suser.tryUpdateLocal();
	const uid = suser.uid;

	const landed = suser.adoptMovedInstanceUrls({
		api: "https://old.test/api",
		cdn: "https://old.test/cdn/",
		gateway: "wss://old.test/gateway/",
		wellknown: "https://old.test/",
	});

	expect(landed).toBe(true);
	expect(suser.uid).toBe(uid);
	const info = readStoredAccounts()!;
	expect(Object.keys(info.users)).toEqual([uid]);
	expect(info.users[uid].serverurls.api).toBe("https://old.test/api/v9");
	expect(info.users[uid].serverurls.wellknown).toBe("https://old.test");
});

it("a refused re-key keeps the old-key record (old wellknown) in the store while the session moved", () => {
	const error = vi.spyOn(console, "error").mockImplementation(() => {});
	const suser = makeAccount();
	const oldUid = suser.uid;
	localStorage.setItem("userinfos", JSON.stringify({currentuser: oldUid, users: {}}));
	suser.tryUpdateLocal();
	vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
		throw quota();
	});

	expect(suser.adoptMovedInstanceUrls(movedUrls())).toBe(false);

	// The session's identity and URLs moved...
	expect(suser.uid).toBe("rekey@example.testhttps://moved.test");
	expect(suser.serverurls.wellknown).toBe("https://moved.test");
	// ...the stored record didn't: the raw store (past the refusal overlay) keeps the old key
	// with the old wellknown inside.
	const raw = JSON.parse(localStorage.getItem("userinfos")!);
	expect(Object.keys(raw.users)).toEqual([oldUid]);
	expect(raw.users[oldUid].serverurls.wellknown).toBe("https://old.test");
	// The no-duplicate guarantee: a reload built from the stored record computes the old uid.
	expect(new Specialuser(raw.users[oldUid]).uid).toBe(oldUid);
	expect(error).toHaveBeenCalledTimes(1);
});

it("a stale duplicate at the new key is replaced by the live record", () => {
	const suser = makeAccount();
	const oldUid = suser.uid;
	const newUid = "rekey@example.testhttps://moved.test";
	const stale = makeAccount().toJSON();
	stale.token = "stale";
	localStorage.setItem("userinfos", JSON.stringify({currentuser: null, users: {[newUid]: stale}}));
	suser.tryUpdateLocal();
	expect(Object.keys(readStoredAccounts()!.users).sort()).toEqual([oldUid, newUid].sort());

	expect(suser.adoptMovedInstanceUrls(movedUrls())).toBe(true);

	const info = readStoredAccounts();
	expect(Object.keys(info!.users)).toEqual([newUid]);
	expect(info!.users[newUid].token).toBe("t1");
});

it("an unreadable store reads as refusal: identity moved, nothing written, logged once", () => {
	const error = vi.spyOn(console, "error").mockImplementation(() => {});
	const suser = makeAccount();
	localStorage.setItem("userinfos", "{");

	expect(suser.adoptMovedInstanceUrls(movedUrls())).toBe(false);

	expect(suser.uid).toBe("rekey@example.testhttps://moved.test");
	expect(localStorage.getItem("userinfos")).toBe("{");
	expect(error).toHaveBeenCalledTimes(1);
});

it("rekeyStoredUsers re-keys moved records, follows currentuser, and leaves unmoved keys alone", () => {
	const moved = makeAccount();
	const staying = new Specialuser({
		serverurls: {
			api: "https://staying.test/api",
			cdn: "https://staying.test/cdn",
			gateway: "wss://staying.test/gateway",
			wellknown: "https://staying.test",
		},
		email: "staying@example.test",
		token: "t1",
	});
	// The dev button's loop left each record with its freshly resolved URLs; only one moved.
	const movedRecord = moved.toJSON();
	movedRecord.serverurls = movedUrls();
	const info = {currentuser: moved.uid, users: {[moved.uid]: movedRecord}};
	info.users[staying.uid] = staying.toJSON();

	rekeyStoredUsers(info);

	const newMovedUid = "rekey@example.testhttps://moved.test";
	expect(Object.keys(info.users).sort()).toEqual([staying.uid, newMovedUid].sort());
	// The moved record sits under its recomputed uid, its URLs normalised by the pass.
	expect(info.users[newMovedUid].serverurls.wellknown).toBe("https://moved.test");
	expect(info.users[newMovedUid].serverurls.api).toBe("https://moved.test/api/v9");
	// The untouched record keeps its key and its record.
	expect(info.users[staying.uid]).toBe(staying.toJSON());
	expect(info.currentuser).toBe(newMovedUid);
});
