import {afterEach, expect, it, vi} from "vitest";
import type {PendingLogoutEntry} from "./utils/utils.js";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("./localuser");
await import("./channel");
const {gatewayUser} = await import("./test/gateway.js");
const {clearWellKnownsAndReload, Localuser, refreshWellKnownsAndRekey} =
	await import("./localuser");
const {
	Specialuser,
	SW,
	getStringURLMap,
	handleRekeyStorageEvent,
	onIdentityMoved,
	readStoredAccounts,
	resetFoldWarnsForTests,
	resetInMemoryMovesForTests,
	rekeyStoredUsers,
	rekeyUsersSnapshot,
} = await import("./utils/utils.js");
const {activeAccountUidForTests, noteActiveAccount, resetUnauthorizedNavForTests} =
	await import("./utils/apiFetch.js");
const {resetSettingOverlayForTests} = await import("./utils/storage/settingOverlay.js");
const {addInstance, captureRequests} = await import("./test/setup.js");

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

/** A second account on another instance, so a test can assert on a move to a DISTINCT new uid
 * (makeAccount always rekeys to the same one). */
function secondAccount() {
	return new Specialuser({
		serverurls: {
			api: "https://second-old.test/api",
			cdn: "https://second-old.test/cdn",
			gateway: "wss://second-old.test/gateway",
			wellknown: "https://second-old.test",
		},
		email: "second@example.test",
		token: "t1",
	});
}
function secondMovedUrls() {
	return {
		api: "https://second-moved.test/api",
		cdn: "https://second-moved.test/cdn",
		gateway: "wss://second-moved.test/gateway",
		wellknown: "https://second-moved.test",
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
		// As the real constructor leaves them: serverurls and info are the same object.
		info: suser.serverurls,
		serverurls: suser.serverurls,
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
	// A refused re-key leaves the re-keyed map in the session overlay and readItem prefers it:
	// without this, the next test's writes would read a leftover map, not the raw store.
	resetSettingOverlayForTests();
	localStorage.removeItem("channelDraftsV1");
	sessionStorage.removeItem("currentuser");
	// The D3 passes' once-per-page warns must not let one test silence the next.
	resetFoldWarnsForTests();
	// A landed adoption arms mover memory; without this one test's mover heals in the next.
	resetInMemoryMovesForTests();
});

/** A Spacebar instance discovery answer of the shape addInstance's well-known route returns. */
const v2Shape = (origin: string) =>
	Response.json({
		api: {baseUrl: origin},
		gateway: {baseUrl: origin.replace(/^http/, "ws")},
		cdn: {baseUrl: origin},
	});

it("the dev button's re-key re-reads after its awaits and records entries, so a stale tab converges (R3-2)", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	addInstance("http://btn-a.test");
	addInstance("http://btn-b.test");
	const emailA = "btn-a@btn.test";
	const emailB = "btn-b@btn.test";
	const oldA = emailA + "http://btn-a-old.test";
	const newA = emailA + "http://btn-a.test";
	const oldB = emailB + "http://btn-b.test";
	const newB = emailB + "http://btn-b-moved.test";
	localStorage.setItem(
		"userinfos",
		JSON.stringify({
			currentuser: null,
			users: {
				// `value` points the button's per-key discovery at the instance the account moved to.
				[oldA]: {
					serverurls: {
						value: "http://btn-a.test",
						api: "http://btn-a-old.test/api/v9",
						cdn: "http://btn-a-old.test/cdn",
						gateway: "ws://btn-a-old.test/gateway",
						wellknown: "http://btn-a-old.test",
					},
					email: emailA,
					token: "btn-a-token",
					loggedin: true,
				},
				[oldB]: {
					serverurls: {
						api: "http://btn-b.test/api/v9",
						cdn: "http://btn-b.test/cdn",
						gateway: "ws://btn-b.test/gateway",
						wellknown: "http://btn-b.test",
					},
					email: emailB,
					token: "btn-b-token",
					loggedin: true,
				},
			},
		}),
	);
	// A live stale instance at A's old key: after the button's write it must converge through
	// the recorded entry (slice 3's follower).
	const stale = new Specialuser({
		serverurls: {
			api: "http://btn-a-old.test/api/v9",
			cdn: "http://btn-a-old.test/cdn",
			gateway: "ws://btn-a-old.test/gateway",
			wellknown: "http://btn-a-old.test",
		},
		email: emailA,
		token: "btn-a-token",
	});
	expect(stale.uid).toBe(oldA);

	// Hold the button's discovery for A mid-window: the fetch only answers once the test has
	// landed a foreign re-key on B (the await window the stale read used to span).
	let releaseA!: (value: Response) => void;
	const heldA = new Promise<Response>((res) => (releaseA = res));
	const wellknownA = captureRequests("http://btn-a.test/.well-known/spacebar/client", () => heldA);
	const run = refreshWellKnownsAndRekey();
	await vi.waitUntil(() => wellknownA.length === 1);

	// A foreign adoption lands on B while the button's fetches are out: B's record moves
	// O→N with its ledger entry, as another tab's convergence write would.
	const info = JSON.parse(localStorage.getItem("userinfos")!);
	const bUrls = info.users[oldB].serverurls;
	info.users[newB] = {
		...info.users[oldB],
		serverurls: {...bUrls, wellknown: "http://btn-b-moved.test"},
	};
	delete info.users[oldB];
	info.rekeys = {
		[oldB]: {
			to: newB,
			serverurls: {...bUrls, wellknown: "http://btn-b-moved.test"},
			token: "btn-b-token",
			at: 1,
		},
	};
	localStorage.setItem("userinfos", JSON.stringify(info));

	releaseA(v2Shape("http://btn-a.test"));
	await run;

	const after = JSON.parse(localStorage.getItem("userinfos")!);
	// The foreign move survived the button's write, entry and all.
	expect(after.users[newB].token).toBe("btn-b-token");
	expect(after.users[oldB]).toBeUndefined();
	expect(after.rekeys[oldB]).toMatchObject({to: newB, at: 1});
	// The button's own move landed under its recomputed uid AND carries a ledger entry.
	expect(after.users[oldA]).toBeUndefined();
	expect(after.users[newA].token).toBe("btn-a-token");
	expect(after.rekeys[oldA]).toMatchObject({to: newA, token: "btn-a-token"});
	// A stale tab converges through the recorded entry (the D3 storage follower).
	handleRekeyStorageEvent(
		new StorageEvent("storage", {key: "userinfos", newValue: localStorage.getItem("userinfos")}),
	);
	expect(stale.uid).toBe(newA);
});

it("the dev button skips a null record at a key instead of failing the whole pass", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const emailD = "btn-d@btn.test";
	const uidD = emailD + "http://btn-d.test";
	localStorage.setItem("userinfos", JSON.stringify({currentuser: null, users: {[uidD]: null}}));

	// The corrupt-store shape the fold skips (F1): the button's per-key read must skip it,
	// not reject the whole Promise.all for every account on the instance.
	await expect(refreshWellKnownsAndRekey()).resolves.toBeUndefined();

	// The corrupt key survives the button's write untouched — never resurrected, never read.
	const after = JSON.parse(localStorage.getItem("userinfos")!);
	expect(after.users[uidD]).toBeNull();
});

it("the dev button skips a junk object at a key instead of failing the whole pass", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const uidJ = "btn-j@btn.testjunk-key";
	localStorage.setItem("userinfos", JSON.stringify({currentuser: null, users: {[uidJ]: {}}}));

	// A truthy object without serverurls passes the object check but holds no URLs to read
	// (TASK-212's junk surface): the button's per-key read must skip it too, not reject the
	// whole Promise.all for every account on the instance.
	await expect(refreshWellKnownsAndRekey()).resolves.toBeUndefined();

	const after = JSON.parse(localStorage.getItem("userinfos")!);
	expect(after.users[uidJ]).toEqual({});
});

it("the dev button skips a record whose serverurls object holds no URL field", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const uidK = "btn-k@btn.testfieldless-key";
	localStorage.setItem(
		"userinfos",
		JSON.stringify({
			currentuser: null,
			users: {[uidK]: {email: "btn-k@btn.test", serverurls: {}}},
		}),
	);

	// The junk shape one step past the missing-serverurls one: serverurls IS an object, so
	// the object guards pass, but no URL field derives a key — getapiurls would throw on
	// it inside the Promise.all and reject the pass for every account on the instance.
	await expect(refreshWellKnownsAndRekey()).resolves.toBeUndefined();

	const after = JSON.parse(localStorage.getItem("userinfos")!);
	expect(after.users[uidK]).toEqual({email: "btn-k@btn.test", serverurls: {}});
});

it("the dev button's fresh-read assignment skips a record turned serverurls-less mid-window", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	addInstance("http://btn-l.test");
	const emailL = "btn-l@btn.test";
	const uidL = emailL + "http://btn-l.test";
	localStorage.setItem(
		"userinfos",
		JSON.stringify({
			currentuser: null,
			users: {
				[uidL]: {
					serverurls: {
						api: "http://btn-l.test/api/v9",
						cdn: "http://btn-l.test/cdn",
						gateway: "ws://btn-l.test/gateway",
						wellknown: "http://btn-l.test",
					},
					email: emailL,
					token: "btn-l-token",
					loggedin: true,
				},
			},
		}),
	);

	// Hold L's discovery mid-window; a concurrent writer replaces the record with the junk
	// shape (a serverurls object with no URL field) while it is out.
	let releaseL!: (value: Response) => void;
	const heldL = new Promise<Response>((res) => (releaseL = res));
	const wellknownL = captureRequests("http://btn-l.test/.well-known/spacebar/client", () => heldL);
	const run = refreshWellKnownsAndRekey();
	await vi.waitUntil(() => wellknownL.length === 1);
	const info = JSON.parse(localStorage.getItem("userinfos")!);
	info.users[uidL] = {email: emailL, serverurls: {}};
	localStorage.setItem("userinfos", JSON.stringify(info));
	releaseL(v2Shape("http://btn-l.test"));
	await run;

	// The assignment guard skipped the junk shape: the fetched URLs did not land on a
	// record that cannot construct — handing it the URLs would give it an identity the
	// next re-key pass records against. The junk keeps the only shape it had (re-keying
	// may have moved it to its derived uid-key; it is still the same bare record).
	const after = JSON.parse(localStorage.getItem("userinfos")!);
	const junkL = after.users[uidL] ?? after.users[emailL + "undefinedhttp://btn-l.test"];
	expect(junkL).toEqual({email: emailL, serverurls: {}});
});

it("the dev button's fresh-read assignment skips a record turned serverurls-null mid-window", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	addInstance("http://btn-m.test");
	const emailM = "btn-m@btn.test";
	const uidM = emailM + "http://btn-m.test";
	localStorage.setItem(
		"userinfos",
		JSON.stringify({
			currentuser: null,
			users: {
				[uidM]: {
					serverurls: {
						api: "http://btn-m.test/api/v9",
						cdn: "http://btn-m.test/cdn",
						gateway: "ws://btn-m.test/gateway",
						wellknown: "http://btn-m.test",
					},
					email: emailM,
					token: "btn-m-token",
					loggedin: true,
				},
			},
		}),
	);

	// Hold M's discovery mid-window; a concurrent writer strips the record's serverurls
	// (null — the F1 shape) while it is out.
	let releaseM!: (value: Response) => void;
	const heldM = new Promise<Response>((res) => (releaseM = res));
	const wellknownM = captureRequests("http://btn-m.test/.well-known/spacebar/client", () => heldM);
	const run = refreshWellKnownsAndRekey();
	await vi.waitUntil(() => wellknownM.length === 1);
	const info = JSON.parse(localStorage.getItem("userinfos")!);
	info.users[uidM] = {email: emailM, serverurls: null};
	localStorage.setItem("userinfos", JSON.stringify(info));
	releaseM(v2Shape("http://btn-m.test"));
	await run;

	// The guard's serverurls clause skipped it: the fetched URLs did not overwrite the
	// null — same identity-minting hazard as the junk-object shape, same posture.
	const after = JSON.parse(localStorage.getItem("userinfos")!);
	const junkM = after.users[uidM] ?? after.users[emailM + "undefinedhttp://btn-m.test"];
	expect(junkM).toEqual({email: emailM, serverurls: null});
});

it("the dev button does not resurrect a record removed during its window", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	addInstance("http://btn-c.test");
	const emailC = "btn-c@btn.test";
	const uidC = emailC + "http://btn-c.test";
	localStorage.setItem(
		"userinfos",
		JSON.stringify({
			currentuser: null,
			users: {
				[uidC]: {
					serverurls: {
						api: "http://btn-c.test/api/v9",
						cdn: "http://btn-c.test/cdn",
						gateway: "ws://btn-c.test/gateway",
						wellknown: "http://btn-c.test",
					},
					email: emailC,
					token: "btn-c-token",
					loggedin: true,
				},
			},
		}),
	);

	// Hold C's discovery mid-window; a foreign tab logs the account out while it is out.
	let releaseC!: (value: Response) => void;
	const heldC = new Promise<Response>((res) => (releaseC = res));
	const wellknownC = captureRequests("http://btn-c.test/.well-known/spacebar/client", () => heldC);
	const run = refreshWellKnownsAndRekey();
	await vi.waitUntil(() => wellknownC.length === 1);
	const info = JSON.parse(localStorage.getItem("userinfos")!);
	delete info.users[uidC];
	localStorage.setItem("userinfos", JSON.stringify(info));
	releaseC(v2Shape("http://btn-c.test"));
	await run;

	// The fetched URLs did not resurrect the removed record: skipped in the fresh re-read.
	const after = JSON.parse(localStorage.getItem("userinfos")!);
	expect(after.users[uidC]).toBeUndefined();
	expect(
		warn.mock.calls.some((call) => String(call[0]).includes("a concurrent writer already moved")),
	).toBe(true);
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
	// Pinned: discovery drift to null cannot green this test through an unmoved record.
	expect(key).toBe("rekey@example.testhttps://moved.test");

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

it("adoption fires the identity-moved hooks with (oldUid, newUid)", () => {
	const calls: [string, string][] = [];
	const off = onIdentityMoved((oldUid, newUid) => calls.push([oldUid, newUid]));
	const suser = makeAccount();
	const oldUid = suser.uid;
	localStorage.setItem("userinfos", JSON.stringify({currentuser: null, users: {}}));
	suser.tryUpdateLocal();

	suser.adoptMovedInstanceUrls(movedUrls());

	expect(calls).toEqual([[oldUid, "rekey@example.testhttps://moved.test"]]);
	// Unregistered, the spy hears nothing further.
	off();
	calls.length = 0;
	const other = secondAccount();
	other.adoptMovedInstanceUrls(secondMovedUrls());
	expect(calls).toEqual([]);
});

it("rekeyUsersSnapshot renames the key, follows currentuser, and lets the moved record win a collision", () => {
	const oldUid = "rekey@example.testhttps://old.test";
	const newUid = "rekey@example.testhttps://moved.test";
	const user = makeAccount().toJSON();
	const info = {currentuser: oldUid, users: {other: "keep", [newUid]: "collision", [oldUid]: user}};

	rekeyUsersSnapshot(info, oldUid, newUid);

	expect(info.users[oldUid]).toBeUndefined();
	expect(info.users[newUid]).toBe(user);
	expect(info.users.other).toBe("keep");
	expect(info.currentuser).toBe(newUid);
	// A currentuser naming some other account stays as it is.
	rekeyUsersSnapshot(info, "someone-else", "someone-new");
	expect(info.currentuser).toBe(newUid);
});

it("adoption moves the page's active-account registration in both outcomes", () => {
	const suser = makeAccount();
	noteActiveAccount(suser.uid);
	localStorage.setItem("userinfos", JSON.stringify({currentuser: null, users: {}}));
	suser.tryUpdateLocal();
	suser.adoptMovedInstanceUrls(movedUrls());
	expect(activeAccountUidForTests()).toBe("rekey@example.testhttps://moved.test");
	// refusal outcome: own registration still moves
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
		throw quota();
	});
	const other = secondAccount();
	noteActiveAccount(other.uid);
	expect(other.adoptMovedInstanceUrls(secondMovedUrls())).toBe(false);
	expect(activeAccountUidForTests()).toBe("second@example.testhttps://second-moved.test");
});

it("a swapped-out account's adoption doesn't steal the active registration", () => {
	const suser = makeAccount();
	noteActiveAccount(suser.uid);
	localStorage.setItem("userinfos", JSON.stringify({currentuser: null, users: {}}));
	suser.tryUpdateLocal();
	const active = secondAccount();
	noteActiveAccount(active.uid);
	suser.adoptMovedInstanceUrls(movedUrls()); // landed, but not the active account
	expect(activeAccountUidForTests()).toBe(active.uid);
});

it("adoption of URLs this client can't parse changes nothing and warns", () => {
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const suser = makeAccount();
	const oldUid = suser.uid;
	localStorage.setItem("userinfos", JSON.stringify({currentuser: oldUid, users: {}}));
	suser.tryUpdateLocal();
	const urls = suser.serverurls;

	expect(
		suser.adoptMovedInstanceUrls({
			api: "https://ok.test/api",
			cdn: "https://ok.test/cdn",
			gateway: "not a url",
			wellknown: "https://ok.test",
		}),
	).toBe(false);

	expect(suser.uid).toBe(oldUid);
	expect(suser.serverurls).toBe(urls);
	expect(warn).toHaveBeenCalledTimes(1);
	// Nothing moved, nothing written: the store keeps the account as it was.
	const raw = JSON.parse(localStorage.getItem("userinfos")!);
	expect(Object.keys(raw.users)).toEqual([oldUid]);
});

it("a recovery that resolves unparseable URLs leaves the store unmoved and the loop retrying", async () => {
	vi.spyOn(document, "getElementById").mockImplementation(() => fakeElement());
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	// Discovery answers a well-known whose gateway isn't a URL; getApiUrlsV2 passes it through.
	captureRequests(
		"https://moved.test/.well-known/spacebar/client",
		() =>
			new Response(
				JSON.stringify({
					api: {baseUrl: "https://moved.test"},
					gateway: {baseUrl: "not a url"},
					cdn: {baseUrl: "https://moved.test"},
				}),
				{headers: {"Content-Type": "application/json"}},
			),
	);
	getStringURLMap().set("https://old.test", "https://moved.test");

	const suser = makeAccount();
	const oldUid = suser.uid;
	localStorage.setItem("userinfos", JSON.stringify({currentuser: null, users: {}}));
	suser.tryUpdateLocal();

	const user = recoveryUser(suser);
	// The session's URL objects before the recovery: the declined revert must leave exactly
	// these in place.
	const prevInfo = user.info;
	const prevUrls = user.serverurls;
	// Before the fix, normalisation threw inside the close listener: the promise rejected and
	// the reconnect retries stopped.
	await expect(user.socketClosed(undefined, 4000)).resolves.toBeUndefined();
	user.swapped = true;

	// Declined: nothing adopted — the session's URL objects are exactly what they were.
	expect(user.info).toBe(prevInfo);
	expect(user.serverurls).toBe(prevUrls);

	const raw = JSON.parse(localStorage.getItem("userinfos")!);
	expect(Object.keys(raw.users)).toEqual([oldUid]);
	expect(raw.users[oldUid].serverurls.wellknown).toBe("https://old.test");
	// Identity unmoved: the session still runs the account it ran.
	expect(suser.uid).toBe(oldUid);
	expect(warn).toHaveBeenCalledTimes(1);
	// Don't shadow later discovery of this well-known (captures sit ahead of addInstance routes).
	captureRequests(
		"https://moved.test/.well-known/spacebar/client",
		() => new Response(null, {status: 404}),
	);
});

it("a same-wellknown recovery whose save refuses keeps the session on ONE home", async () => {
	vi.spyOn(document, "getElementById").mockImplementation(() => fakeElement());
	const error = vi.spyOn(console, "error").mockImplementation(() => {});
	// The instance moved api/cdn/gateway behind an UNCHANGED wellknown.
	captureRequests(
		"https://same.test/.well-known/spacebar/client",
		() =>
			new Response(
				JSON.stringify({
					api: {baseUrl: "https://newapi.test"},
					gateway: {baseUrl: "wss://newapi.test"},
					cdn: {baseUrl: "https://newapi.test"},
				}),
				{headers: {"Content-Type": "application/json"}},
			),
	);

	const suser = new Specialuser({
		serverurls: {
			api: "https://same.test/api",
			cdn: "https://same.test/cdn",
			gateway: "wss://same.test/gateway",
			wellknown: "https://same.test",
		},
		email: "rekey@example.test",
		token: "t1",
	});
	const uid = suser.uid;
	localStorage.setItem("userinfos", JSON.stringify({currentuser: null, users: {}}));
	suser.tryUpdateLocal();
	const realSetItem = Storage.prototype.setItem;
	vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
		// Refuse every write carrying the moved URLs: the full save AND the fields fallback
		// (outside the window it saves memory's own urls at the uid) both carry newapi.test,
		// so the raw store keeps the old-key record with its own (old) URLs.
		if (this === localStorage && key === "userinfos" && value.includes("newapi.test")) {
			throw quota();
		}
		return realSetItem.call(this, key, value);
	});

	const user = recoveryUser(suser);
	const prevInfo = user.info;
	const prevUrls = user.serverurls;
	await user.socketClosed(undefined, 4000);
	user.swapped = true;

	// ONE home: the session and the identity both run the moved URLs (the old discriminator
	// reverted the session's URLs here — gateway on the dead origin, API on the moved one).
	expect(user.info.api).toBe("https://newapi.test/api/v9");
	expect(user.serverurls.gateway).toBe("wss://newapi.test");
	expect(user.info).not.toBe(prevInfo);
	expect(user.serverurls).not.toBe(prevUrls);
	expect(suser.serverurls.api).toBe("https://newapi.test/api/v9");
	expect(suser.serverurls.cdn).toBe("https://newapi.test");
	expect(suser.serverurls.gateway).toBe("wss://newapi.test");
	// The raw store keeps the record at its key, with its own (old) URLs.
	const raw = JSON.parse(localStorage.getItem("userinfos")!);
	expect(Object.keys(raw.users)).toEqual([uid]);
	expect(raw.users[uid].serverurls.wellknown).toBe("https://same.test");
	expect(raw.users[uid].serverurls.api).toBe("https://same.test/api/v9");
	expect(error).toHaveBeenCalledTimes(1);
	// Don't shadow later discovery of this well-known (captures sit ahead of addInstance routes).
	captureRequests(
		"https://same.test/.well-known/spacebar/client",
		() => new Response(null, {status: 404}),
	);
});

it("the tab's session pick follows a landed re-key and stays put on refusal", () => {
	const suser = makeAccount();
	const oldUid = suser.uid;
	localStorage.setItem("userinfos", JSON.stringify({currentuser: null, users: {}}));
	suser.tryUpdateLocal();
	sessionStorage.setItem("currentuser", oldUid);

	suser.adoptMovedInstanceUrls(movedUrls());
	expect(sessionStorage.getItem("currentuser")).toBe("rekey@example.testhttps://moved.test");

	// Refusal keeps the stale pick: it is what still finds the old-key record at reload.
	const other = secondAccount();
	const pick = other.uid; // the account's uid moves even on refusal; the pick doesn't
	sessionStorage.setItem("currentuser", pick);
	vi.spyOn(console, "error").mockImplementation(() => {});
	const realSetItem = Storage.prototype.setItem;
	vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
		// Refuse only the account store: a wrongly-run pick write (sessionStorage) would land,
		// so the stays-put assert below can actually fail.
		if (this === localStorage && key === "userinfos") throw quota();
		return realSetItem.call(this, key, value);
	});
	expect(other.adoptMovedInstanceUrls(secondMovedUrls())).toBe(false);
	expect(sessionStorage.getItem("currentuser")).toBe(pick);
});

it("a refreshed token still saves at the old key through the refused window", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const suser = makeAccount();
	const oldUid = suser.uid;
	localStorage.setItem("userinfos", JSON.stringify({currentuser: oldUid, users: {}}));
	suser.tryUpdateLocal();
	const realSetItem = Storage.prototype.setItem;
	vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
		// A full store refuses the re-keyed record (its moved URLs); the fields-only fallback
		// at the old key still fits.
		if (this === localStorage && key === "userinfos" && value.includes("moved.test")) throw quota();
		return realSetItem.call(this, key, value);
	});

	expect(suser.adoptMovedInstanceUrls(movedUrls())).toBe(false);
	suser.json.token = "t2";
	expect(suser.tryUpdateLocal()).toBe(false);

	const raw = JSON.parse(localStorage.getItem("userinfos")!);
	expect(Object.keys(raw.users)).toEqual([oldUid]);
	// The fallback carried the fresh token onto the old-key record...
	expect(raw.users[oldUid].token).toBe("t2");
	// ...keeping the record's own URLs, so its key still matches its wellknown (no reload
	// duplicate) and the next reload re-walks recovery with the fresh token.
	expect(raw.users[oldUid].serverurls.wellknown).toBe("https://old.test");
	expect(new Specialuser(raw.users[oldUid]).uid).toBe(oldUid);
	// The fallback write itself wasn't refused: nothing to warn about.
	expect(warn).not.toHaveBeenCalled();
});

it("remove() through the refused window deletes the old-key record", () => {
	const error = vi.spyOn(console, "error").mockImplementation(() => {});
	const suser = makeAccount();
	const oldUid = suser.uid;
	const newUid = "rekey@example.testhttps://moved.test";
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
	localStorage.setItem(
		"userinfos",
		JSON.stringify({
			currentuser: oldUid,
			users: {[oldUid]: suser.toJSON(), [staying.uid]: staying.toJSON()},
		}),
	);
	// The tab's pick kept the old key through the refusal.
	sessionStorage.setItem("currentuser", oldUid);
	const realSetItem = Storage.prototype.setItem;
	let rekeyRefused = false;
	vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
		// The store refuses the re-key's write; remove()'s smaller write still lands.
		if (this === localStorage && key === "userinfos" && !rekeyRefused) {
			rekeyRefused = true;
			throw quota();
		}
		return realSetItem.call(this, key, value);
	});

	expect(suser.adoptMovedInstanceUrls(movedUrls())).toBe(false);
	suser.remove();

	const raw = JSON.parse(localStorage.getItem("userinfos")!);
	// The account is gone under both keys — the raw store's old key and the overlay's new one.
	expect(raw.users[oldUid]).toBeUndefined();
	expect(raw.users[newUid]).toBeUndefined();
	expect(Object.keys(raw.users)).toEqual([staying.uid]);
	// The store's pick (kept old through the refusal) named the removed account: reassigned.
	expect(raw.currentuser).toBe(staying.uid);
	// The tab's pick named the old key: gone with the account.
	expect(sessionStorage.getItem("currentuser")).toBeNull();
	expect(error).toHaveBeenCalledTimes(1);
});

it("a landed save after a no-overlay refusal moves the record instead of duplicating it", () => {
	const error = vi.spyOn(console, "error").mockImplementation(() => {});
	const suser = makeAccount();
	const oldUid = suser.uid;
	const newUid = "rekey@example.testhttps://moved.test";
	localStorage.setItem("userinfos", JSON.stringify({currentuser: null, users: {}}));
	suser.tryUpdateLocal();
	// A cycle: serialiseForStore throws at the writeAccounts argument, so the refusal writes
	// NO overlay — the raw store keeps the old-key record through the window.
	suser.json.bad = {};
	suser.json.bad.self = suser.json.bad;
	const realSetItem = Storage.prototype.setItem;
	let rekeyRefused = false;
	const setItemSpy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (
		this: Storage,
		key,
		value,
	) {
		// The store refuses the re-key's write (if it ever gets that far); later writes land.
		if (this === localStorage && key === "userinfos" && !rekeyRefused) {
			rekeyRefused = true;
			throw quota();
		}
		return realSetItem.call(this, key, value);
	});

	expect(suser.adoptMovedInstanceUrls(movedUrls())).toBe(false);
	expect(suser.uid).toBe(newUid);
	// No overlay was written: the raw store still holds the old-key record.
	const mid = JSON.parse(localStorage.getItem("userinfos")!);
	expect(Object.keys(mid.users)).toEqual([oldUid]);
	expect(mid.users[oldUid].serverurls.wellknown).toBe("https://old.test");

	// The window's later landed save (the cycle gone) must MOVE the record, not add a key.
	setItemSpy.mockRestore();
	delete suser.json.bad;
	expect(suser.tryUpdateLocal()).toBe(true);

	const raw = JSON.parse(localStorage.getItem("userinfos")!);
	expect(Object.keys(raw.users)).toEqual([newUid]);
	expect(raw.users[newUid].serverurls.wellknown).toBe("https://moved.test");
	expect(error).toHaveBeenCalledTimes(1);
});

it("a landed re-key after a no-overlay refusal moves the raw store's record and its pointers", () => {
	const error = vi.spyOn(console, "error").mockImplementation(() => {});
	const suser = makeAccount();
	const oldUid = suser.uid;
	const secondMovedUid = "rekey@example.testhttps://second-moved.test";
	localStorage.setItem("userinfos", JSON.stringify({currentuser: oldUid, users: {}}));
	suser.tryUpdateLocal();
	// A cycle: serialiseForStore throws at the writeAccounts argument, so the refusal writes
	// NO overlay — the raw store keeps the old-key record through the window.
	suser.json.bad = {};
	suser.json.bad.self = suser.json.bad;

	expect(suser.adoptMovedInstanceUrls(movedUrls())).toBe(false);
	// The window froze the raw store at the old key while the session moved on.
	const mid = JSON.parse(localStorage.getItem("userinfos")!);
	expect(Object.keys(mid.users)).toEqual([oldUid]);

	delete suser.json.bad;
	// The tab's pick still names the key the raw store froze at.
	sessionStorage.setItem("currentuser", oldUid);
	expect(suser.adoptMovedInstanceUrls(secondMovedUrls())).toBe(true);

	const raw = JSON.parse(localStorage.getItem("userinfos")!);
	// The record the WINDOW froze at the old key moved too, not just this adoption's old
	// key: one record, or the next reload finds the stale old-key one beside the new.
	expect(Object.keys(raw.users)).toEqual([secondMovedUid]);
	expect(raw.users[secondMovedUid].serverurls.wellknown).toBe("https://second-moved.test");
	expect(raw.currentuser).toBe(secondMovedUid);
	expect(sessionStorage.getItem("currentuser")).toBe(secondMovedUid);
	expect(error).toHaveBeenCalledTimes(1);
});

it("a landed save through a no-overlay refusal window moves the store's pick and the tab's", () => {
	const error = vi.spyOn(console, "error").mockImplementation(() => {});
	const suser = makeAccount();
	const oldUid = suser.uid;
	const newUid = "rekey@example.testhttps://moved.test";
	const second = secondAccount();
	localStorage.setItem(
		"userinfos",
		JSON.stringify({
			currentuser: oldUid,
			users: {[oldUid]: suser.toJSON(), [second.uid]: second.toJSON()},
		}),
	);
	sessionStorage.setItem("currentuser", oldUid);
	suser.json.bad = {};
	suser.json.bad.self = suser.json.bad;

	expect(suser.adoptMovedInstanceUrls(movedUrls())).toBe(false);
	const mid = JSON.parse(localStorage.getItem("userinfos")!);
	expect(Object.keys(mid.users).sort()).toEqual([oldUid, second.uid].sort());

	delete suser.json.bad;
	expect(suser.tryUpdateLocal()).toBe(true);

	const raw = JSON.parse(localStorage.getItem("userinfos")!);
	// The record moved — oldUid gone, the second account untouched.
	expect(Object.keys(raw.users).sort()).toEqual([newUid, second.uid].sort());
	// The pointers the window froze at the old key followed the record, or the next
	// reload boots whatever account the stale pick falls through to.
	expect(raw.currentuser).toBe(newUid);
	expect(sessionStorage.getItem("currentuser")).toBe(newUid);
	// End to end: the store's pick names a key its record recomputes to.
	expect(new Specialuser(raw.users[raw.currentuser]).uid).toBe(raw.currentuser);
	expect(error).toHaveBeenCalledTimes(1);
});

it("a chained refusal keeps the fields fallback at the FIRST refused key", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const suser = makeAccount();
	const oldUid = suser.uid;
	localStorage.setItem("userinfos", JSON.stringify({currentuser: oldUid, users: {}}));
	suser.tryUpdateLocal();
	const realSetItem = Storage.prototype.setItem;
	vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
		// The store refuses every write carrying the moved URLs (both moves'); the fields
		// fallback at the old key — the raw store's own URLs — still fits.
		if (this === localStorage && key === "userinfos" && value.includes("moved.test")) {
			throw quota();
		}
		return realSetItem.call(this, key, value);
	});

	expect(suser.adoptMovedInstanceUrls(movedUrls())).toBe(false);
	// A second refused move (cross-wellknown again): the fallback must keep the FIRST old
	// key — the one the raw store actually holds.
	expect(suser.adoptMovedInstanceUrls(secondMovedUrls())).toBe(false);
	suser.json.token = "t2";
	expect(suser.tryUpdateLocal()).toBe(false);

	const raw = JSON.parse(localStorage.getItem("userinfos")!);
	expect(Object.keys(raw.users)).toEqual([oldUid]);
	// The fresh token reached the record the next reload actually reads.
	expect(raw.users[oldUid].token).toBe("t2");
	expect(raw.users[oldUid].serverurls.wellknown).toBe("https://old.test");
});

it("the fields fallback heals a window another writer closed underneath it", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const suser = makeAccount();
	const oldUid = suser.uid;
	const newUid = "rekey@example.testhttps://moved.test";
	localStorage.setItem("userinfos", JSON.stringify({currentuser: oldUid, users: {}}));
	suser.tryUpdateLocal();
	const realSetItem = Storage.prototype.setItem;
	const refuseFirstWrite = () => {
		let refused = false;
		return vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (
			this: Storage,
			key,
			value,
		) {
			if (this === localStorage && key === "userinfos" && !refused) {
				refused = true;
				throw quota();
			}
			return realSetItem.call(this, key, value);
		});
	};

	let spy = refuseFirstWrite();
	expect(suser.adoptMovedInstanceUrls(movedUrls())).toBe(false);
	spy.mockRestore();
	// The account switcher's bulk save lands the re-key while this tab's window is open.
	localStorage.setItem(
		"userinfos",
		JSON.stringify({currentuser: newUid, users: {[newUid]: suser.toJSON()}}),
	);
	spy = refuseFirstWrite();
	suser.json.token = "t2";
	expect(suser.tryUpdateLocal()).toBe(false);
	spy.mockRestore();

	const raw = JSON.parse(localStorage.getItem("userinfos")!);
	expect(Object.keys(raw.users)).toEqual([newUid]);
	// The heal found the record at uid (not the window's vanished old key): the token
	// landed on the record the next reload reads.
	expect(raw.users[newUid].token).toBe("t2");
	expect(raw.users[newUid].serverurls.wellknown).toBe("https://moved.test");
});

it("a same-wellknown refused save lands the moved URLs at the unchanged key", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const suser = new Specialuser({
		serverurls: {
			api: "https://same.test/api",
			cdn: "https://same.test/cdn",
			gateway: "wss://same.test/gateway",
			wellknown: "https://same.test",
		},
		email: "rekey@example.test",
		token: "t1",
	});
	const uid = suser.uid;
	localStorage.setItem("userinfos", JSON.stringify({currentuser: null, users: {}}));
	suser.tryUpdateLocal();
	const realSetItem = Storage.prototype.setItem;
	let refused = false;
	vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
		// Refuse only the FIRST userinfos write (the whole-account save); the fields
		// fallback after it still lands.
		if (this === localStorage && key === "userinfos" && !refused) {
			refused = true;
			throw quota();
		}
		return realSetItem.call(this, key, value);
	});

	// Same wellknown, api/cdn/gateway moved behind it: the uid can't move, so no window
	// opens — the fallback must save memory's own (moved) URLs at the unchanged key.
	// (api as discovery resolves it: the moved host's base plus /api, which the adoption
	// normalisation folds to /v9.)
	expect(
		suser.adoptMovedInstanceUrls({
			api: "https://newapi.test/api",
			cdn: "https://newapi.test",
			gateway: "wss://newapi.test",
			wellknown: "https://same.test",
		}),
	).toBe(false);

	const raw = JSON.parse(localStorage.getItem("userinfos")!);
	expect(Object.keys(raw.users)).toEqual([uid]);
	expect(raw.users[uid].serverurls.api).toBe("https://newapi.test/api/v9");
	expect(raw.users[uid].serverurls.wellknown).toBe("https://same.test");
	expect(new Specialuser(raw.users[uid]).uid).toBe(uid);
});

it("adopting the moved URLs twice keeps one record and still lands", () => {
	const suser = makeAccount();
	localStorage.setItem("userinfos", JSON.stringify({currentuser: null, users: {}}));
	suser.tryUpdateLocal();

	expect(suser.adoptMovedInstanceUrls(movedUrls())).toBe(true);
	// The dev button's follow-up adoption once the store is already re-keyed: idempotent.
	expect(suser.adoptMovedInstanceUrls(movedUrls())).toBe(true);

	const info = readStoredAccounts()!;
	expect(Object.keys(info.users)).toEqual(["rekey@example.testhttps://moved.test"]);
	expect(info.users["rekey@example.testhttps://moved.test"].serverurls.wellknown).toBe(
		"https://moved.test",
	);
});

it("an identity move rekeys the session's channel drafts", () => {
	const suser = makeAccount();
	const oldUid = suser.uid;
	localStorage.setItem("userinfos", JSON.stringify({currentuser: null, users: {}}));
	suser.tryUpdateLocal();
	localStorage.setItem(
		"channelDraftsV1",
		JSON.stringify({
			[oldUid + ":123"]: "draft text",
			// A sibling account's uid extends this one's (the same email on the same host,
			// another port): its keys share the prefix but aren't this account's drafts.
			[oldUid + ":8443:123"]: "sibling",
			"other:1": "keep",
		}),
	);

	suser.adoptMovedInstanceUrls(movedUrls());

	expect(JSON.parse(localStorage.getItem("channelDraftsV1")!)).toEqual({
		"rekey@example.testhttps://moved.test:123": "draft text",
		[oldUid + ":8443:123"]: "sibling",
		"other:1": "keep",
	});
});

it("a refused save through the window leaves the tab's pick on the key the store still holds", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const suser = makeAccount();
	const oldUid = suser.uid;
	const second = secondAccount();
	localStorage.setItem(
		"userinfos",
		JSON.stringify({
			currentuser: second.uid,
			users: {[oldUid]: suser.toJSON(), [second.uid]: second.toJSON()},
		}),
	);
	// The tab's pick names the account being re-keyed; the store's names the second account.
	sessionStorage.setItem("currentuser", oldUid);
	const realSetItem = Storage.prototype.setItem;
	vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
		// Refuse every userinfos write carrying the moved URLs: the re-key's write and the
		// whole-account save both refuse; the fields fallback at the old key — the raw
		// store's own URLs — still fits.
		if (this === localStorage && key === "userinfos" && value.includes("moved.test")) {
			throw quota();
		}
		return realSetItem.call(this, key, value);
	});

	expect(suser.adoptMovedInstanceUrls(movedUrls())).toBe(false);
	suser.json.token = "t2";
	expect(suser.tryUpdateLocal()).toBe(false);

	// The refused save moved nothing: the tab's pick still names the key the raw store
	// holds, or the next reload misses and falls through to whatever currentuser names.
	expect(sessionStorage.getItem("currentuser")).toBe(oldUid);
	const raw = JSON.parse(localStorage.getItem("userinfos")!);
	expect(Object.keys(raw.users).sort()).toEqual([oldUid, second.uid].sort());
	expect(raw.currentuser).toBe(second.uid);
	// The pick's target still recomputes to its key: the reload finds the record.
	expect(new Specialuser(raw.users[oldUid]).uid).toBe(oldUid);
});

it("the fields-fallback heal follows the pick it heals away", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const suser = makeAccount();
	const oldUid = suser.uid;
	const newUid = "rekey@example.testhttps://moved.test";
	localStorage.setItem("userinfos", JSON.stringify({currentuser: oldUid, users: {}}));
	suser.tryUpdateLocal();
	sessionStorage.setItem("currentuser", oldUid);
	const realSetItem = Storage.prototype.setItem;
	const refuseFirstWrite = () => {
		let refused = false;
		return vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (
			this: Storage,
			key,
			value,
		) {
			if (this === localStorage && key === "userinfos" && !refused) {
				refused = true;
				throw quota();
			}
			return realSetItem.call(this, key, value);
		});
	};

	let spy = refuseFirstWrite();
	expect(suser.adoptMovedInstanceUrls(movedUrls())).toBe(false);
	spy.mockRestore();
	// The account switcher's bulk save lands the re-key while this tab's window is open.
	localStorage.setItem(
		"userinfos",
		JSON.stringify({currentuser: newUid, users: {[newUid]: suser.toJSON()}}),
	);
	// The tab's pick still names the vanished old key.
	sessionStorage.setItem("currentuser", oldUid);
	spy = refuseFirstWrite();
	suser.json.token = "t2";
	expect(suser.tryUpdateLocal()).toBe(false);
	spy.mockRestore();

	// The heal moved the window's pointers with it: the pick names the key the record
	// lives at, not the vanished one the window froze it on.
	expect(sessionStorage.getItem("currentuser")).toBe(newUid);
	const raw = JSON.parse(localStorage.getItem("userinfos")!);
	expect(raw.users[newUid].token).toBe("t2");
});

it("rekeyStoredUsers warns when a collision drops a record", () => {
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	// Two records whose recomputed uid is the same: last in iteration order wins — loudly,
	// so a dropped record is visible instead of silent data loss.
	const info: {
		currentuser: string | null;
		users: Record<string, {email: string; token: string; serverurls: unknown}>;
	} = {
		currentuser: null,
		users: {
			"rekey@example.testhttps://old1.test": {
				email: "rekey@example.test",
				token: "a",
				serverurls: movedUrls(),
			},
			"rekey@example.testhttps://old2.test": {
				email: "rekey@example.test",
				token: "b",
				serverurls: movedUrls(),
			},
		},
	};

	rekeyStoredUsers(info);

	const newUid = "rekey@example.testhttps://moved.test";
	expect(Object.keys(info.users)).toEqual([newUid]);
	expect(info.users[newUid].token).toBe("b");
	expect(warn).toHaveBeenCalledTimes(1);
});

it("rekeyStoredUsers drops an unconstructable record loudly when a move claimed its key", () => {
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	// Iteration order puts the moveable record first: it re-keys onto the junk record's old
	// key, and the constructor-throw catch then keeps the junk AT THAT KEY — silently
	// displacing the landed move while the ledger entry still describes it (TASK-205). The
	// constructable record must win, loudly.
	const info: {
		currentuser: string | null;
		users: Record<string, {email: string; token?: string; serverurls?: unknown}>;
	} = {
		currentuser: null,
		users: {
			"rekey@example.testhttps://old1.test": {
				email: "rekey@example.test",
				token: "a",
				serverurls: movedUrls(),
			},
			"rekey@example.testhttps://moved.test": {email: "junk@example.test"},
		},
	};

	const moved = rekeyStoredUsers(info);

	const newUid = "rekey@example.testhttps://moved.test";
	expect(moved.get("rekey@example.testhttps://old1.test")).toBe(newUid);
	// The landed move survives at its key; the junk is dropped, not displacing it.
	expect(info.users[newUid].token).toBe("a");
	expect(warn).toHaveBeenCalledTimes(1);
});

it("the re-key collision drop records a dropped cookie account's orphaned cookie", () => {
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	// Two constructable records re-key onto one uid: last wins — and the DROPPED one here is
	// a logged-in cookie account whose cookie outlives the record (TASK-206, D6's class
	// outside D6's named sites). The pending logout rides `info`, the caller's save.
	const info: {
		currentuser: string | null;
		users: Record<string, any>;
		rekeys?: Record<string, {to: string; token: string}>;
		pendingLogouts?: Record<string, PendingLogoutEntry>;
	} = {
		currentuser: null,
		users: {
			"rekey@example.testhttps://old1.test": {
				email: "rekey@example.test",
				serverurls: {...movedUrls(), api: "https://cookiehost.test/api"},
				auth_mode: "cookie",
				loggedin: true,
			},
			"rekey@example.testhttps://old2.test": {
				email: "rekey@example.test",
				token: "b",
				serverurls: movedUrls(),
			},
		},
	};

	rekeyStoredUsers(info);

	const newUid = "rekey@example.testhttps://moved.test";
	expect(Object.keys(info.users)).toEqual([newUid]);
	expect(info.users[newUid].token).toBe("b");
	expect(warn).toHaveBeenCalledTimes(1);
	// The dropped mover's ledger entry is built from the record captured at move time
	// (R7), not from whatever the collision left at the moved key: it names the dropped
	// record's own token — null here (the dropped mover is the cookie record) — where a
	// rebuild from the survivor would name "b".
	expect(info.rekeys?.["rekey@example.testhttps://old1.test"]).toMatchObject({
		to: newUid,
		token: null,
	});
	// The recorded api is the dropped record's at drop time — already folded to /v9 by its
	// own construction pass (the constructor normalizes serverurls in place). The host,
	// which the next start's cookie ender keys on, is what the recording is for.
	expect(info.pendingLogouts).toEqual({
		"cookiehost.test": {
			api: "https://cookiehost.test/api/v9",
			attempts: 0,
			since: expect.any(Number),
		},
	});
});

it("a collision drop onto a cookie survivor holding the slot records nothing", () => {
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	// The fold's rule, mirrored: the survivor keeping the key is itself a logged-in
	// cookie account on the same api host — the slot's one cookie is the survivor's own
	// live session, so the dropped record's cookie is not an orphan, proof or not
	// (pre-READY records carry no id to prove).
	const info: {
		currentuser: string | null;
		users: Record<string, any>;
		pendingLogouts?: Record<string, PendingLogoutEntry>;
	} = {
		currentuser: null,
		users: {
			"rekey@example.testhttps://old1.test": {
				email: "rekey@example.test",
				serverurls: {...movedUrls(), api: "https://cookiehost.test/api"},
				auth_mode: "cookie",
				loggedin: true,
			},
			"rekey@example.testhttps://old2.test": {
				email: "rekey@example.test",
				serverurls: {...movedUrls(), api: "https://cookiehost.test/api"},
				auth_mode: "cookie",
				loggedin: true,
			},
		},
	};

	rekeyStoredUsers(info);

	expect(info.pendingLogouts).toBeUndefined();
	expect(warn).toHaveBeenCalledTimes(1);
});

it("a collision drop onto a same-account same-host token survivor records nothing (self-race)", () => {
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	// The survivor is the same account's token record (same string id and email, same api
	// host): it does not hold the cookie slot, but the dropped cookie is that account's
	// own live session — the self-race exemption suppresses the recording.
	const info: {
		currentuser: string | null;
		users: Record<string, any>;
		pendingLogouts?: Record<string, PendingLogoutEntry>;
	} = {
		currentuser: null,
		users: {
			"rekey@example.testhttps://old1.test": {
				email: "rekey@example.test",
				id: "acct-1",
				serverurls: {...movedUrls(), api: "https://cookiehost.test/api"},
				auth_mode: "cookie",
				loggedin: true,
			},
			"rekey@example.testhttps://old2.test": {
				email: "rekey@example.test",
				id: "acct-1",
				token: "b",
				serverurls: {...movedUrls(), api: "https://cookiehost.test/api"},
			},
		},
	};

	rekeyStoredUsers(info);

	expect(info.pendingLogouts).toBeUndefined();
	expect(warn).toHaveBeenCalledTimes(1);
});

it("the self-race proof stays fail-closed on a missing email", () => {
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	// Both records share a string id and the same api host but carry no email: the proof
	// needs a string email on BOTH sides (two missing emails are not a proof), so the
	// recording stands — the dropped cookie is treated as orphaned.
	const info: {
		currentuser: string | null;
		users: Record<string, any>;
		pendingLogouts?: Record<string, PendingLogoutEntry>;
	} = {
		currentuser: null,
		users: {
			"undefinedhttps://old1.test": {
				id: "acct-1",
				serverurls: {...movedUrls(), api: "https://cookiehost.test/api"},
				auth_mode: "cookie",
				loggedin: true,
			},
			"undefinedhttps://old2.test": {
				id: "acct-1",
				token: "b",
				serverurls: {...movedUrls(), api: "https://cookiehost.test/api"},
			},
		},
	};

	rekeyStoredUsers(info);

	expect(info.pendingLogouts).toEqual({
		"cookiehost.test": {
			api: "https://cookiehost.test/api/v9",
			attempts: 0,
			since: expect.any(Number),
		},
	});
	expect(warn).toHaveBeenCalledTimes(1);
});

it("the self-race proof passes on two null emails: a null-null proof records nothing (12-04)", () => {
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	// The 12-04 relax of the 12-03 strict letter: two records AFFIRMATIVELY email-less
	// (null on BOTH sides) with the same string id are provably the same account — a
	// defensive shape: this client's producers write email only as a string (adduser), so
	// affirmative nulls reach the proof from foreign stores, where the proof is the string
	// id plus the hostname slot. Two undefineds are
	// still not a proof (the pin above). The survivor holds the dropped cookie's slot for
	// its own account: recording it would end the account's own live session.
	const info: {
		currentuser: string | null;
		users: Record<string, any>;
		pendingLogouts?: Record<string, PendingLogoutEntry>;
	} = {
		currentuser: null,
		users: {
			"nullhttps://null1.test": {
				email: null,
				id: "acct-null",
				serverurls: {...movedUrls(), api: "https://cookiehostnull.test/api"},
				auth_mode: "cookie",
				loggedin: true,
			},
			"nullhttps://null2.test": {
				email: null,
				id: "acct-null",
				token: "b",
				serverurls: {...movedUrls(), api: "https://cookiehostnull.test/api"},
			},
		},
	};

	rekeyStoredUsers(info);

	expect(info.pendingLogouts).toBeUndefined();
	expect(warn).toHaveBeenCalledTimes(1);
});

it("the catch-branch junk drop records the junk's cookie, not the survivor's", () => {
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	// The constructable mover lands first; the cookie-shaped junk at its key (a wellknown
	// the URL constructor rejects) drops through the catch — and the recording names the
	// JUNK's api. Swapped arguments would name the survivor's instead.
	const info: {
		currentuser: string | null;
		users: Record<string, any>;
		pendingLogouts?: Record<string, PendingLogoutEntry>;
	} = {
		currentuser: null,
		users: {
			"rekey@example.testhttps://old1.test": {
				email: "rekey@example.test",
				serverurls: {...movedUrls(), api: "https://cookiea.test/api"},
				auth_mode: "cookie",
				loggedin: true,
			},
			"rekey@example.testhttps://moved.test": {
				email: "junk@example.test",
				serverurls: {
					api: "https://cookiejunk.test/api",
					cdn: "https://cookiejunk.test",
					gateway: "wss://cookiejunk.test/gateway",
					wellknown: "not a url",
				},
				auth_mode: "cookie",
				loggedin: true,
			},
		},
	};

	rekeyStoredUsers(info);

	expect(info.pendingLogouts).toEqual({
		"cookiejunk.test": {
			api: "https://cookiejunk.test/api",
			attempts: 0,
			since: expect.any(Number),
		},
	});
	expect(warn).toHaveBeenCalledTimes(1);
});

it("a collision drop whose api is not a URL records nothing and does not throw", () => {
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	// Throw-safety: the junk's api must be URL-parseable before a slot can name it — an
	// api that isn't a URL holds no cookie this client could end, and the drop must stay
	// a warn, not a throw out of the pass.
	const info: {
		currentuser: string | null;
		users: Record<string, any>;
		pendingLogouts?: Record<string, PendingLogoutEntry>;
	} = {
		currentuser: null,
		users: {
			"rekey@example.testhttps://old1.test": {
				email: "rekey@example.test",
				serverurls: movedUrls(),
			},
			"rekey@example.testhttps://moved.test": {
				email: "junk@example.test",
				serverurls: {
					api: "not a url",
					cdn: "https://cookiejunk.test",
					gateway: "wss://cookiejunk.test/gateway",
					wellknown: "https://moved.test",
				},
				auth_mode: "cookie",
				loggedin: true,
			},
		},
	};

	rekeyStoredUsers(info);

	expect(info.pendingLogouts).toBeUndefined();
	expect(warn).toHaveBeenCalledTimes(1);
});

it("recovery replacing a stale duplicate warns; re-adopting its own record stays silent", () => {
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const suser = makeAccount();
	const oldUid = suser.uid;
	const newUid = "rekey@example.testhttps://moved.test";
	// The reload duplicate the bug created: a record at the new uid with an older token.
	localStorage.setItem(
		"userinfos",
		JSON.stringify({
			currentuser: oldUid,
			users: {
				[oldUid]: suser.toJSON(),
				[newUid]: {...suser.toJSON(), token: "stale", serverurls: movedUrls()},
			},
		}),
	);

	expect(suser.adoptMovedInstanceUrls(movedUrls())).toBe(true);
	const raw = JSON.parse(localStorage.getItem("userinfos")!);
	expect(Object.keys(raw.users)).toEqual([newUid]);
	expect(raw.users[newUid].token).toBe(suser.toJSON().token);
	expect(warn).toHaveBeenCalledTimes(1);

	// Idempotent re-adoption replaces the account's OWN record: not data loss, no warn.
	const warns = warn.mock.calls.length;
	expect(suser.adoptMovedInstanceUrls(movedUrls())).toBe(true);
	expect(warn).toHaveBeenCalledTimes(warns);
});

it("the button's same-key URL refresh reaches the tab's live instances too (R4)", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	addInstance("http://btn-d.test");
	const emailD = "btn-d@btn.test";
	const uidD = emailD + "http://btn-d.test";
	// api/cdn/gateway changed under an UNCHANGED wellknown: the stored record holds the stale
	// URLs, and its `value` points the button's discovery at the instance answering today.
	// No key moves — but the tab's live instance still holds the stale URLs, and any save
	// before the reload would write them back over the refresh.
	localStorage.setItem(
		"userinfos",
		JSON.stringify({
			currentuser: null,
			users: {
				[uidD]: {
					serverurls: {
						value: "http://btn-d.test",
						api: "http://btn-d-stale.test/api/v9",
						cdn: "http://btn-d-stale.test/cdn",
						gateway: "ws://btn-d-stale.test/gateway",
						wellknown: "http://btn-d.test",
					},
					email: emailD,
					token: "btn-d-token",
					loggedin: true,
				},
			},
		}),
	);
	const live = new Specialuser({
		serverurls: {
			api: "http://btn-d-stale.test/api/v9",
			cdn: "http://btn-d-stale.test/cdn",
			gateway: "ws://btn-d-stale.test/gateway",
			wellknown: "http://btn-d.test",
		},
		email: emailD,
		token: "btn-d-token",
	});
	expect(live.uid).toBe(uidD);

	await refreshWellKnownsAndRekey();

	// The refresh reached the tab's memory, not only the store (gateway normalises to the
	// bare host, like every moved URL does).
	expect(live.json.serverurls.api).toBe("http://btn-d.test/api/v9");
	expect(live.json.serverurls.gateway).toBe("ws://btn-d.test");
	expect(live.uid).toBe(uidD);
	// The stored record refreshed too (that side was never in question).
	const after = JSON.parse(localStorage.getItem("userinfos")!);
	expect(after.users[uidD].serverurls.api).toBe("http://btn-d.test/api/v9");
	expect(after.users[uidD].serverurls.wellknown).toBe("http://btn-d.test");
});

it("a refused write leaves the button's live instance and the tab's pick at the old key (R5)", async () => {
	const error = vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	addInstance("http://btn-e.test");
	addInstance("http://btn-e-moved.test");
	const emailE = "btn-e@btn.test";
	const oldE = emailE + "http://btn-e-old.test";
	const newE = emailE + "http://btn-e-moved.test";
	localStorage.setItem(
		"userinfos",
		JSON.stringify({
			currentuser: null,
			users: {
				[oldE]: {
					serverurls: {
						value: "http://btn-e-moved.test",
						api: "http://btn-e-old.test/api/v9",
						cdn: "http://btn-e-old.test/cdn",
						gateway: "ws://btn-e-old.test/gateway",
						wellknown: "http://btn-e-old.test",
					},
					email: emailE,
					token: "btn-e-token",
					loggedin: true,
				},
			},
		}),
	);
	const stale = new Specialuser({
		serverurls: {
			api: "http://btn-e-old.test/api/v9",
			cdn: "http://btn-e-old.test/cdn",
			gateway: "ws://btn-e-old.test/gateway",
			wellknown: "http://btn-e-old.test",
		},
		email: emailE,
		token: "btn-e-token",
	});
	expect(stale.uid).toBe(oldE);
	sessionStorage.setItem("currentuser", oldE);
	const realSetItem = Storage.prototype.setItem;
	vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
		// The store refuses every userinfos write (a full quota); everything else lands.
		if (this === localStorage && key === "userinfos") throw quota();
		return realSetItem.call(this, key, value);
	});

	await refreshWellKnownsAndRekey();

	// followSessionPick's contract: LANDED writes only — memory and the pick stay at the old
	// key, which is what still finds the record after the reload.
	expect(stale.uid).toBe(oldE);
	expect(sessionStorage.getItem("currentuser")).toBe(oldE);
	// The raw store keeps the record (the refused blob sits in the overlay; afterEach resets it).
	const raw = JSON.parse(localStorage.getItem("userinfos")!);
	expect(raw.users[oldE].token).toBe("btn-e-token");
	expect(raw.users[newE]).toBeUndefined();
	expect(error).toHaveBeenCalledTimes(1);
});

it("the ledger entry builds from the moved record even when a kept record shares its key (R7)", () => {
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const good = {email: "rekey@example.test", token: "b", serverurls: movedUrls()};
	// Iteration order matters: the moved record is processed first and lands at the moved
	// key; the kept unconstructable record (no serverurls) sits at that same key and its
	// construction throws into the catch — which must NOT displace the landed move
	// (TASK-205): the constructable record the entry describes keeps the key, the junk
	// drops loudly.
	const info: {
		currentuser: string | null;
		users: Record<string, {email: string; token: string; serverurls?: unknown}>;
		rekeys?: Record<string, {to: string; token: string; serverurls: {wellknown: string}}>;
	} = {
		currentuser: null,
		users: {
			"rekey@example.testhttps://old2.test": good,
			"rekey@example.testhttps://moved.test": {email: "rekey@example.test", token: "bad"},
		},
	};

	const moved = rekeyStoredUsers(info);

	// The entry must come from the record captured at move time, not from whatever a
	// collision left at the moved key — this is what makes the TASK-205 drop safe: the
	// entry still describes the record that holds the key.
	const oldUid = "rekey@example.testhttps://old2.test";
	const newUid = "rekey@example.testhttps://moved.test";
	expect(moved).toEqual(new Map([[oldUid, newUid]]));
	expect(info.rekeys?.[oldUid]).toMatchObject({to: newUid, token: "b"});
	expect(info.rekeys?.[oldUid]?.serverurls.wellknown).toBe("https://moved.test");
	// The constructable record keeps the key; the junk drop is the loud collision warn.
	expect(info.users[newUid].token).toBe("b");
	expect(warn.mock.calls.some((call) => String(call[0]).includes("re-key collision"))).toBe(true);
});

it("the dev button's batch insert does not supersede: chained twin moves keep both entries (TASK-200 review 3)", () => {
	vi.spyOn(console, "warn").mockImplementation(() => {});
	// Same-id twins re-keying in one button pass, X→Y first in iteration order: the
	// batch's inserts are simultaneous, not later evidence, so neither insert may delete
	// the other's entry — each twin's stale tab converges through its own entry (R3-2).
	const info: {
		currentuser: string | null;
		users: Record<string, any>;
		rekeys?: Record<string, any>;
	} = {
		currentuser: null,
		users: {
			"twin@example.testhttps://x.supersede.test": {
				serverurls: {
					api: "https://y.supersede.test/api",
					cdn: "https://y.supersede.test/cdn",
					gateway: "wss://y.supersede.test/gateway",
					wellknown: "https://y.supersede.test",
				},
				email: "twin@example.test",
				token: "twin-token",
				id: "twin-id",
				loggedin: true,
			},
			"twin@example.testhttps://w.supersede.test": {
				serverurls: {
					api: "https://x.supersede.test/api",
					cdn: "https://x.supersede.test/cdn",
					gateway: "wss://x.supersede.test/gateway",
					wellknown: "https://x.supersede.test",
				},
				email: "twin@example.test",
				token: "twin-token",
				id: "twin-id",
				loggedin: true,
			},
		},
	};

	rekeyStoredUsers(info);

	const xUid = "twin@example.testhttps://x.supersede.test";
	const wUid = "twin@example.testhttps://w.supersede.test";
	const yUid = "twin@example.testhttps://y.supersede.test";
	// Both moves landed (X's record at Y, W's record onto X's vacated key), both entries
	// recorded.
	expect(Object.keys(info.users).sort()).toEqual([xUid, yUid].sort());
	expect(info.rekeys?.[xUid]).toMatchObject({to: yUid});
	expect(info.rekeys?.[wUid]).toMatchObject({to: xUid});
});

it("refreshWellKnownsAndRekey and clearWellKnownsAndReload update a live Localuser's info/serverurls and clear caches before reload (TASK-192 r5/r6)", async () => {
	vi.spyOn(console, "warn").mockImplementation(() => {});
	addInstance("http://lu-sync-moved.test");
	addInstance("http://lu-same-key.test");
	const emailMove = "lu-move@btn.test";
	const oldMoveUid = emailMove + "http://lu-sync-old.test";
	const emailSame = "lu-same@btn.test";
	const sameUid = emailSame + "http://lu-same-key.test";
	const searchBox = document.getElementById("searchBox") ?? document.createElement("div");
	const addedSearchBox = !searchBox.isConnected;
	if (addedSearchBox) {
		searchBox.id = "searchBox";
		document.body.append(searchBox);
	}
	const movedSuser = new Specialuser({
		serverurls: {
			api: "http://lu-sync-old.test/api/v9",
			cdn: "http://lu-sync-old.test/cdn",
			gateway: "ws://lu-sync-old.test/gateway",
			wellknown: "http://lu-sync-old.test",
		},
		email: emailMove,
		token: "lu-move-token",
	});
	const sameSuser = new Specialuser({
		serverurls: {
			api: "http://lu-same-stale.test/api/v9",
			cdn: "http://lu-same-stale.test/cdn",
			gateway: "ws://lu-same-stale.test/gateway",
			wellknown: "http://lu-same-key.test",
		},
		email: emailSame,
		token: "lu-same-token",
	});
	const luMoved = new Localuser(movedSuser);
	const luSame = new Localuser(sameSuser);
	// Seed userinfos AFTER constructing Localuser (its constructor saves perminfo defaults,
	// which would overwrite the fixture's `value` discovery pointer).
	localStorage.setItem(
		"userinfos",
		JSON.stringify({
			currentuser: oldMoveUid,
			users: {
				[oldMoveUid]: {
					serverurls: {
						value: "http://lu-sync-moved.test",
						api: "http://lu-sync-old.test/api/v9",
						cdn: "http://lu-sync-old.test/cdn",
						gateway: "ws://lu-sync-old.test/gateway",
						wellknown: "http://lu-sync-old.test",
					},
					email: emailMove,
					token: "lu-move-token",
					loggedin: true,
				},
				[sameUid]: {
					serverurls: {
						api: "http://lu-same-stale.test/api/v9",
						cdn: "http://lu-same-stale.test/cdn",
						gateway: "ws://lu-same-stale.test/gateway",
						wellknown: "http://lu-same-key.test",
					},
					email: emailSame,
					token: "lu-same-token",
					loggedin: true,
				},
			},
		}),
	);
	localStorage.setItem("instanceinfo", JSON.stringify({stale: true}));
	const order: string[] = [];
	const postSpy = vi.spyOn(SW, "postMessage").mockImplementation(async (msg) => {
		if ((msg as {code?: string})?.code === "clearCdnCache") {
			order.push("clearCdnCache");
			expect(localStorage.getItem("instanceinfo")).toBeNull();
			expect(luMoved.info.api).toBe("http://lu-sync-moved.test/api/v9");
		}
		return undefined as never;
	});
	const reloadSpy = vi.fn(() => {
		order.push("reload");
		// Localuser.info/serverurls and persisted userinfos are already updated before reload runs.
		expect(luMoved.info.api).toBe("http://lu-sync-moved.test/api/v9");
		expect(luMoved.serverurls.api).toBe("http://lu-sync-moved.test/api/v9");
		expect(luMoved.info.wellknown).toBe("http://lu-sync-moved.test");
		expect(luSame.info.api).toBe("http://lu-same-key.test/api/v9");
		expect(luSame.serverurls.api).toBe("http://lu-same-key.test/api/v9");
	});
	try {
		await clearWellKnownsAndReload(reloadSpy);
		expect(order).toEqual(["clearCdnCache", "reload"]);
		expect(reloadSpy).toHaveBeenCalledTimes(1);
		expect(localStorage.getItem("instanceinfo")).toBeNull();
		const after = JSON.parse(localStorage.getItem("userinfos")!);
		expect(after.users[emailMove + "http://lu-sync-moved.test"]?.serverurls.api).toBe(
			"http://lu-sync-moved.test/api/v9",
		);
		expect(after.users[oldMoveUid]).toBeUndefined();
	} finally {
		postSpy.mockRestore();
		localStorage.removeItem("instanceinfo");
		luMoved.uncaptureRefreshURL();
		luSame.uncaptureRefreshURL();
		if (addedSearchBox) searchBox.remove();
		resetUnauthorizedNavForTests();
	}
});

it("refreshWellKnownsAndRekey persists pendingLogouts when a re-key collision drops a cookie record (PR #262)", async () => {
	vi.spyOn(console, "warn").mockImplementation(() => {});
	addInstance("http://collide-dst.test");
	const email = "collide@btn.test";
	const srcUid = email + "http://collide-src.test";
	const dstUid = email + "http://collide-dst.test";
	localStorage.setItem(
		"userinfos",
		JSON.stringify({
			currentuser: dstUid,
			users: {
				// First in iteration order: cookie account on collide-src that re-keys onto collide-dst,
				// then collides with the existing header account already at collide-dst and is dropped.
				[srcUid]: {
					serverurls: {
						value: "http://collide-dst.test",
						api: "http://collide-src.test/api/v9",
						cdn: "http://collide-src.test/cdn",
						gateway: "ws://collide-src.test/gateway",
						wellknown: "http://collide-src.test",
						authCookie: true,
					},
					email,
					auth_mode: "cookie",
					id: "user-src",
					loggedin: true,
				},
				[dstUid]: {
					serverurls: {
						api: "http://collide-dst.test/api/v9",
						cdn: "http://collide-dst.test/cdn",
						gateway: "ws://collide-dst.test/gateway",
						wellknown: "http://collide-dst.test",
					},
					email,
					token: "dst-token",
					id: "user-dst",
					loggedin: true,
				},
			},
		}),
	);

	await refreshWellKnownsAndRekey();

	const persisted = JSON.parse(localStorage.getItem("userinfos")!);
	expect(persisted.users[srcUid]).toBeUndefined();
	expect(persisted.users[dstUid]?.token).toBe("dst-token");
	expect(persisted.pendingLogouts?.["collide-dst.test"]).toEqual({
		api: "http://collide-dst.test/api/v9",
		attempts: 0,
		since: expect.any(Number),
	});
});
