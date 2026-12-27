import {afterEach, expect, it, vi} from "vitest";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("../localuser");
const {Localuser} = await import("../localuser");
const {Specialuser, persistAccountSwitch, resetInMemoryMovesForTests} = await import("./utils.js");
const {resetSettingOverlayForTests} = await import("./storage/settingOverlay");

/** The seam's own warns, not the harness's unrelated console noise. */
function machloketWarns(warn: {mock: {calls: unknown[][]}}) {
	return warn.mock.calls.filter((call) => String(call[0]).startsWith("machloket:"));
}

/** Normalised instance URLs (idempotent under the app's normalisation) for `host`. */
function urls(host: string) {
	return {
		api: `https://${host}/v9`,
		cdn: `https://${host}/cdn`,
		gateway: `wss://${host}/gateway`,
		wellknown: `https://${host}`,
	};
}

const uid = (email: string, host: string) => email + "https://" + host;

function seed(users: Record<string, unknown>, rekeys?: Record<string, unknown>) {
	localStorage.setItem(
		"userinfos",
		JSON.stringify({currentuser: null, users, ...(rekeys ? {rekeys} : {})}),
	);
}

const storedUserinfos = localStorage.getItem("userinfos");
const storedDrafts = localStorage.getItem("channelDraftsV1");
const storedPick = sessionStorage.getItem("currentuser");
const storedSnapshotPick = Localuser.users.currentuser;
afterEach(() => {
	vi.restoreAllMocks();
	if (storedUserinfos !== null) localStorage.setItem("userinfos", storedUserinfos);
	else localStorage.removeItem("userinfos");
	if (storedDrafts !== null) localStorage.setItem("channelDraftsV1", storedDrafts);
	else localStorage.removeItem("channelDraftsV1");
	if (storedPick !== null) sessionStorage.setItem("currentuser", storedPick);
	else sessionStorage.removeItem("currentuser");
	// The file's snapshot is shared by every test in it: the seam writes the pick here.
	Localuser.users.currentuser = storedSnapshotPick;
	// A refused write leaves the refused blob in the session overlay and readItem prefers it:
	// without this, the next test's reads would see a leftover map, not its seed.
	resetSettingOverlayForTests();
	// A landed adoption arms mover memory; without this one test's mover heals in the next.
	resetInMemoryMovesForTests();
});

it("a switch resolves through the ledger and writes only the pick pointer (D4 step 1–2)", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "resolve@example.test";
	const oldUid = uid(email, "old.resolve.test");
	const newUid = uid(email, "new.resolve.test");
	const seedBlob = {
		currentuser: null,
		users: {
			[newUid]: {
				serverurls: urls("new.resolve.test"),
				email,
				token: "mover-token",
				id: "same-id",
				loggedin: true,
			},
		},
		rekeys: {
			[oldUid]: {
				to: newUid,
				serverurls: urls("new.resolve.test"),
				id: "same-id",
				token: null,
				at: 1,
			},
		},
	};
	seed(seedBlob.users, seedBlob.rekeys);

	// No live instance at the picked key here: a stale tab switching to the account its
	// snapshot holds at the old key. This pin is the write shape, not the adoption.
	const resolved = await persistAccountSwitch(oldUid);

	expect(resolved).toBe(newUid);
	expect(sessionStorage.getItem("currentuser")).toBe(newUid);
	// Pointer-only: the store's bytes otherwise stand exactly as seeded — no record payload
	// from this tab's memory rode along.
	const expected = JSON.parse(JSON.stringify(seedBlob));
	expected.currentuser = newUid;
	expect(localStorage.getItem("userinfos")).toBe(JSON.stringify(expected));
	expect(machloketWarns(warn)).toEqual([]);
});

it("a switch to an account the store does not hold warns and keeps today's write (D4 step 3)", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "kept@example.test";
	const pickedUid = uid(email, "kept.test");
	seed({});
	// The picked record lives in this tab's module-init snapshot (a deliberately picked
	// account, or the invite's kept-for-the-session one).
	Localuser.users.users[pickedUid] = new Specialuser({
		serverurls: urls("kept.test"),
		email,
		token: "kept-token",
	});

	try {
		await persistAccountSwitch(pickedUid);
	} finally {
		// The file's snapshot is shared by every test in it.
		delete Localuser.users.users[pickedUid];
	}

	expect(warn).toHaveBeenCalledWith(
		"machloket: switching to an account the store does not hold",
		pickedUid,
	);
	// Today's semantics stand: the snapshot's record is written, with the pointer.
	const stored = JSON.parse(localStorage.getItem("userinfos")!);
	expect(stored.users[pickedUid].token).toBe("kept-token");
	expect(stored.currentuser).toBe(pickedUid);
	expect(sessionStorage.getItem("currentuser")).toBe(pickedUid);
});

it("a switch to an account logged out in another tab refuses and writes nothing (D8, tombstoned twin of D4 step 3)", async () => {
	// The owner's ruling ("end it everywhere"): a removed account is not re-added by a switch.
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "ended@example.test";
	const pickedUid = uid(email, "ended.test");
	const seedBlob = JSON.stringify({currentuser: null, users: {}, removals: {[pickedUid]: {at: 1}}});
	localStorage.setItem("userinfos", seedBlob);
	sessionStorage.removeItem("currentuser");
	const snapshotPick = Localuser.users.currentuser;
	Localuser.users.users[pickedUid] = new Specialuser({
		serverurls: urls("ended.test"),
		email,
		token: "ended-token",
	});

	let result: Awaited<ReturnType<typeof persistAccountSwitch>>;
	try {
		result = await persistAccountSwitch(pickedUid);
	} finally {
		delete Localuser.users.users[pickedUid];
	}

	expect(result).toEqual({refused: "ended-elsewhere"});
	expect(localStorage.getItem("userinfos")).toBe(seedBlob);
	expect(sessionStorage.getItem("currentuser")).toBeNull();
	expect(Localuser.users.currentuser).toBe(snapshotPick);
});

it("a switch whose ledger walk lands on a tombstoned key refuses too (D8: the resolved key is checked)", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "endedwalk@example.test";
	const oldUid = uid(email, "old.endedwalk.test");
	const newUid = uid(email, "new.endedwalk.test");
	// A degenerate unpruned entry: the picked key holds no record and no tombstone, and the
	// walk lands on a key that was logged out.
	const seedBlob = JSON.stringify({
		currentuser: null,
		users: {},
		rekeys: {
			[oldUid]: {to: newUid, serverurls: urls("new.endedwalk.test"), token: "walk-token", at: 1},
		},
		removals: {[newUid]: {at: 2}},
	});
	localStorage.setItem("userinfos", seedBlob);
	sessionStorage.removeItem("currentuser");
	Localuser.users.users[oldUid] = {
		serverurls: urls("old.endedwalk.test"),
		email,
		token: "walk-token",
	};

	let result: Awaited<ReturnType<typeof persistAccountSwitch>>;
	try {
		result = await persistAccountSwitch(oldUid);
	} finally {
		delete Localuser.users.users[oldUid];
	}

	expect(result).toEqual({refused: "ended-elsewhere"});
	expect(localStorage.getItem("userinfos")).toBe(seedBlob);
	expect(sessionStorage.getItem("currentuser")).toBeNull();
});

it("a switch to a moved account does not revert another tab's landed re-key", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "revert@example.test";
	const oldUid = uid(email, "old.revert.test");
	const newUid = uid(email, "new.revert.test");
	const record = {
		serverurls: urls("new.revert.test"),
		email,
		token: "mover-token",
		id: "same-id",
		loggedin: true,
	};
	seed(
		{[newUid]: record},
		{
			[oldUid]: {
				to: newUid,
				serverurls: urls("new.revert.test"),
				id: "same-id",
				token: null,
				at: 1,
			},
		},
	);

	await persistAccountSwitch(oldUid);

	expect(sessionStorage.getItem("currentuser")).toBe(newUid);
	const stored = JSON.parse(localStorage.getItem("userinfos")!);
	// Nothing from the tab's snapshot overwrote the moved record: byte-identical.
	expect(JSON.stringify(stored.users[newUid])).toBe(JSON.stringify(record));
	expect(stored.users[oldUid]).toBeUndefined();
	// The ledger entry survives the pointer write (R3-1).
	expect(stored.rekeys[oldUid]).toMatchObject({to: newUid, at: 1});
	expect(machloketWarns(warn)).toEqual([]);
});

it("a null record at the walked-to key does not take the pointer: step 3 keeps the picked uid", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "nullwalk@example.test";
	const oldUid = uid(email, "old.nullwalk.test");
	const nullUid = uid(email, "null.nullwalk.test");
	seed(
		{[nullUid]: null},
		{
			[oldUid]: {
				to: nullUid,
				serverurls: urls("null.nullwalk.test"),
				id: "same-id",
				token: null,
				at: 1,
			},
		},
	);

	const resolved = await persistAccountSwitch(oldUid);

	// The walk's "holds no record" test must read the corrupt-store null as absent: the
	// entry's target holds no usable record, so step 3 warns (naming the walked-to key the
	// store does not hold) and keeps the picked uid...
	expect(resolved).toBe(oldUid);
	expect(warn).toHaveBeenCalledWith(
		"machloket: switching to an account the store does not hold",
		nullUid,
	);
	// ...and the pointer never lands on the key holding the null.
	expect(sessionStorage.getItem("currentuser")).toBe(oldUid);
	expect(Localuser.users.currentuser).toBe(oldUid);
	const stored = JSON.parse(localStorage.getItem("userinfos")!);
	expect(stored.users[nullUid]).toBeNull();
	expect(stored.currentuser).toBe(oldUid);
});

it("a null at the picked key walks the ledger to the real record the entry names", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "nullpick@example.test";
	const pickedUid = uid(email, "old.nullpick.test");
	const realUid = uid(email, "new.nullpick.test");
	const record = {
		serverurls: urls("new.nullpick.test"),
		email,
		token: "mover-token",
		id: "same-id",
		loggedin: true,
	};
	seed(
		{[pickedUid]: null, [realUid]: record},
		{
			[pickedUid]: {
				to: realUid,
				serverurls: urls("new.nullpick.test"),
				id: "same-id",
				token: null,
				at: 1,
			},
		},
	);

	const resolved = await persistAccountSwitch(pickedUid);

	// The walk follows the entry past the corrupt-store null (the fold skips it without
	// removing), and the pointer-only write lands on the REAL record the entry names —
	// not on the key holding the null (the #261 carried low's pin).
	expect(resolved).toBe(realUid);
	expect(sessionStorage.getItem("currentuser")).toBe(realUid);
	const stored = JSON.parse(localStorage.getItem("userinfos")!);
	expect(JSON.stringify(stored.users[realUid])).toBe(JSON.stringify(record));
	expect(stored.users[pickedUid]).toBeNull();
	expect(stored.currentuser).toBe(realUid);
	expect(machloketWarns(warn)).toEqual([]);
});

it("a resolving switch in a tab that holds the picked session live moves its drafts (D4 step 2)", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "draft@example.test";
	const oldUid = uid(email, "old.draft.test");
	const newUid = uid(email, "new.draft.test");
	// The picked session, live in this tab at the old key — built before the seed so this pin
	// can seed exactly the payload a healthy adoption lands (the store's mover record at the
	// target is byte-shape identical to this tab's payload through the D2 gate set).
	const live = new Specialuser({
		serverurls: urls("old.draft.test"),
		email,
		token: "draft-token",
	});
	const adoptedPayload = JSON.parse(
		JSON.stringify({...live.json, serverurls: urls("new.draft.test")}),
	);
	seed(
		{[newUid]: adoptedPayload},
		{
			// Pre-READY entry shape: the token fallback is the anchor this live instance matches.
			[oldUid]: {
				to: newUid,
				serverurls: urls("new.draft.test"),
				token: "draft-token",
				at: 1,
			},
		},
	);
	localStorage.setItem("channelDraftsV1", JSON.stringify({[`${oldUid}:42`]: "hello draft"}));

	await persistAccountSwitch(oldUid);

	// Direct read of the drafts map: the draft follows the move to the resolved key.
	const drafts = JSON.parse(localStorage.getItem("channelDraftsV1")!);
	expect(drafts[`${newUid}:42`]).toBe("hello draft");
	expect(drafts[`${oldUid}:42`]).toBeUndefined();
	expect(sessionStorage.getItem("currentuser")).toBe(newUid);
	const stored = JSON.parse(localStorage.getItem("userinfos")!);
	expect(stored.currentuser).toBe(newUid);
	// The healthy adoption's own payload is byte-identical to the mover record it replaced.
	expect(JSON.stringify(stored.users[newUid])).toBe(JSON.stringify(adoptedPayload));
	expect(machloketWarns(warn)).toEqual([]);
});

it("a stale invite tab's accept writes only the pick pointer and reverts nothing (M2)", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "invite@example.test";
	const oldUid = uid(email, "old.invite.test");
	const newUid = uid(email, "new.invite.test");
	const record = {
		serverurls: urls("new.invite.test"),
		email,
		token: "mover-token",
		id: "same-id",
		loggedin: true,
	};
	seed(
		{[newUid]: record},
		{
			[oldUid]: {
				to: newUid,
				serverurls: urls("new.invite.test"),
				id: "same-id",
				token: null,
				at: 1,
			},
		},
	);
	// The page-load snapshot (invite.ts's `users`) still holds the record at the old key;
	// the accept's persist sees only the picked uid, and that stale copy reaches no store
	// write — pointer-only, against a fresh read.

	await persistAccountSwitch(oldUid);

	const stored = JSON.parse(localStorage.getItem("userinfos")!);
	expect(JSON.stringify(stored.users[newUid])).toBe(JSON.stringify(record));
	expect(stored.currentuser).toBe(newUid);
	expect(stored.users[oldUid]).toBeUndefined();
	// The ledger entry survives (R3-1).
	expect(stored.rekeys[oldUid]).toMatchObject({to: newUid, at: 1});
	expect(machloketWarns(warn)).toEqual([]);
});

it("a dead payload's resolving switch adopts nothing (R1: D2's dead-payload gate at the seam)", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "dead@example.test";
	const oldUid = uid(email, "old.dead.test");
	const newUid = uid(email, "new.dead.test");
	const record = {
		serverurls: urls("new.dead.test"),
		email,
		token: "mover-token",
		id: "same-id",
		loggedin: true,
	};
	seed(
		{[newUid]: record},
		{
			[oldUid]: {to: newUid, serverurls: urls("new.dead.test"), id: "same-id", token: null, at: 1},
		},
	);
	// The 401 path's dead payload, live in this tab at the old key: landing it over the
	// mover's healthy record at the target would poison the moved account.
	const dead = new Specialuser({
		serverurls: urls("old.dead.test"),
		email,
		token: "stale-token",
		loggedin: false,
	});

	const resolved = await persistAccountSwitch(oldUid);

	// Pointer-only: the pick lands, but nothing else moves.
	expect(resolved).toBe(newUid);
	expect(sessionStorage.getItem("currentuser")).toBe(newUid);
	const stored = JSON.parse(localStorage.getItem("userinfos")!);
	// The mover's record stands byte-identical — no adoption wrote over it.
	expect(JSON.stringify(stored.users[newUid])).toBe(JSON.stringify(record));
	expect(stored.users[oldUid]).toBeUndefined();
	expect(stored.rekeys[oldUid]).toMatchObject({to: newUid, at: 1});
	// No adoption: the dead instance keeps its old key until its own convergence path.
	expect(dead.uid).toBe(oldUid);
	expect(machloketWarns(warn)).toEqual([]);
});

it("a cookie record across api hosts adopts nothing (R1: D2's cookie-host gate at the seam)", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "cookiemark@example.test";
	const oldUid = uid(email, "old.cookiemark.test");
	const newUid = uid(email, "new.cookiemark.test");
	const record = {
		serverurls: urls("new.cookiemark.test"),
		email,
		token: "mover-token",
		id: "same-id",
		loggedin: true,
	};
	seed(
		{[newUid]: record},
		{
			// Pre-READY entry shape so the token anchor matches and the cookie-host gate is
			// what declines: the cookie lives at the old api host, the entry names the new one.
			[oldUid]: {to: newUid, serverurls: urls("new.cookiemark.test"), token: "cookie-token", at: 1},
		},
	);
	const cookieInst = new Specialuser({
		serverurls: urls("old.cookiemark.test"),
		email,
		token: "cookie-token",
		auth_mode: "cookie",
	});

	await persistAccountSwitch(oldUid);

	expect(sessionStorage.getItem("currentuser")).toBe(newUid);
	const stored = JSON.parse(localStorage.getItem("userinfos")!);
	// The mover's record stands byte-identical; the cookie record never lands over it.
	expect(JSON.stringify(stored.users[newUid])).toBe(JSON.stringify(record));
	expect(stored.users[oldUid]).toBeUndefined();
	expect(stored.rekeys[oldUid]).toMatchObject({to: newUid, at: 1});
	expect(cookieInst.uid).toBe(oldUid);
	expect(machloketWarns(warn)).toEqual([]);
});

it("an entry naming a key another account holds adopts nothing (R1: D2's email gate at the seam)", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "hop@example.test";
	const oldUid = uid(email, "old.hold.test");
	const newUid = uid(email, "new.hold.test");
	const otherRecord = {
		serverurls: urls("new.hold.test"),
		email: "holder@example.test",
		token: "holder-token",
		id: "holder-id",
		loggedin: true,
	};
	seed(
		{[newUid]: otherRecord},
		{[oldUid]: {to: newUid, serverurls: urls("new.hold.test"), token: "hop-token", at: 1}},
	);
	const inst = new Specialuser({
		serverurls: urls("old.hold.test"),
		email,
		token: "hop-token",
	});

	await persistAccountSwitch(oldUid);

	expect(sessionStorage.getItem("currentuser")).toBe(newUid);
	const stored = JSON.parse(localStorage.getItem("userinfos")!);
	// The other account's record stands byte-identical: two instances can mint the same id,
	// so a record at the target with another email is not this account's moved record.
	expect(JSON.stringify(stored.users[newUid])).toBe(JSON.stringify(otherRecord));
	expect(stored.users[oldUid]).toBeUndefined();
	expect(inst.uid).toBe(oldUid);
	expect(
		warn.mock.calls.some((call) =>
			String(call[0]).includes("a move onto a key held by another account"),
		),
	).toBe(true);
});

it("a multi-hop walk adopts nothing — pointer only, at the final hop (R1/F7)", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "chain@example.test";
	const oldUid = uid(email, "old.chain.test");
	const midUid = uid(email, "mid.chain.test");
	const finalUid = uid(email, "final.chain.test");
	const record = {
		serverurls: urls("final.chain.test"),
		email,
		token: "mover-token",
		id: "same-id",
		loggedin: true,
	};
	const rekeys = {
		[oldUid]: {to: midUid, serverurls: urls("mid.chain.test"), token: "chain-token", at: 1},
		[midUid]: {
			to: finalUid,
			serverurls: urls("final.chain.test"),
			id: "same-id",
			token: null,
			at: 1,
		},
	};
	seed({[finalUid]: record}, rekeys);
	// The live instance's anchor matches only the FIRST hop's entry: adopting with it would
	// land the instance at hop 1 while the pointer goes to the last hop.
	const inst = new Specialuser({
		serverurls: urls("old.chain.test"),
		email,
		token: "chain-token",
	});

	const resolved = await persistAccountSwitch(oldUid);

	expect(resolved).toBe(finalUid);
	expect(sessionStorage.getItem("currentuser")).toBe(finalUid);
	// No adoption: the walk was two hops, so the instance keeps its old key.
	expect(inst.uid).toBe(oldUid);
	const stored = JSON.parse(localStorage.getItem("userinfos")!);
	// The final hop's record stands byte-identical, and hop 1's key never gains a record.
	expect(JSON.stringify(stored.users[finalUid])).toBe(JSON.stringify(record));
	expect(stored.users[midUid]).toBeUndefined();
	// The ledger stands byte-identical — an adoption would have rewritten it.
	expect(JSON.stringify(stored.rekeys)).toBe(JSON.stringify(rekeys));
	expect(machloketWarns(warn)).toEqual([]);
});

it("step 3 on a readable store revives only the picked record, not the whole snapshot (R2)", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "revive@example.test";
	const pickedUid = uid(email, "revive.test");
	const goneUid = uid("gone@example.test", "gone.test");
	const keeperUid = uid("keeper@example.test", "keeper.test");
	const keeperRecord = {
		serverurls: urls("keeper.test"),
		email: "keeper@example.test",
		token: "keeper-token",
		id: "k-id",
		loggedin: true,
	};
	// The store as a foreign tab left it: it removed its own record and carries a landed
	// re-key entry. No entry names the picked uid.
	seed(
		{[keeperUid]: keeperRecord},
		{[goneUid]: {to: keeperUid, serverurls: urls("keeper.test"), token: "gone-token", at: 1}},
	);
	// This tab's page-load snapshot still holds both the picked record (absent from the
	// store) and the removed one — a whole-snapshot write would resurrect the removal and
	// drop the store's entry.
	Localuser.users.users[pickedUid] = {
		serverurls: urls("revive.test"),
		email,
		token: "picked-token",
	};
	Localuser.users.users[goneUid] = {
		serverurls: urls("gone.test"),
		email: "gone@example.test",
		token: "gone-token",
	};
	try {
		const resolved = await persistAccountSwitch(pickedUid);

		expect(resolved).toBe(pickedUid);
		const stored = JSON.parse(localStorage.getItem("userinfos")!);
		// The other tab's removal stays removed.
		expect(stored.users[goneUid]).toBeUndefined();
		// The picked record landed from the snapshot, with the pointer.
		expect(stored.users[pickedUid].token).toBe("picked-token");
		expect(stored.currentuser).toBe(pickedUid);
		expect(sessionStorage.getItem("currentuser")).toBe(pickedUid);
		// The store's own bytes otherwise stand: the keeper record and the landed entry.
		expect(JSON.stringify(stored.users[keeperUid])).toBe(JSON.stringify(keeperRecord));
		expect(stored.rekeys[goneUid]).toMatchObject({to: keeperUid, at: 1});
		expect(warn).toHaveBeenCalledWith(
			"machloket: switching to an account the store does not hold",
			pickedUid,
		);
	} finally {
		delete Localuser.users.users[pickedUid];
		delete Localuser.users.users[goneUid];
	}
});

it("a foreign write in the seam's read-to-write window survives (R3: no await between them)", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "window@example.test";
	const pickedUid = uid(email, "new.window.test");
	const foreignUid = uid("foreign@example.test", "foreign.test");
	const record = {
		serverurls: urls("new.window.test"),
		email,
		token: "mover-token",
		id: "same-id",
		loggedin: true,
	};
	seed({[pickedUid]: record});
	// A foreign tab's login lands between the seam's read and its pointer write. The
	// microtask is queued BEFORE the call on purpose: the pre-hoist seam reads inside its
	// synchronous prefix and only then suspends on its dynamic import, so a caller-queued
	// microtask always runs after that import's continuation (and after the write) — this
	// ordering is the only one that can actually observe the window.
	const foreignRecord = {
		serverurls: urls("foreign.test"),
		email: "foreign@example.test",
		token: "foreign-token",
		id: "f-id",
		loggedin: true,
	};
	const foreignBlob = JSON.parse(localStorage.getItem("userinfos")!);
	foreignBlob.users[foreignUid] = foreignRecord;
	queueMicrotask(() => localStorage.setItem("userinfos", JSON.stringify(foreignBlob)));

	await persistAccountSwitch(pickedUid);

	const stored = JSON.parse(localStorage.getItem("userinfos")!);
	// The pointer write saw the foreign record: it survives the seam's write.
	expect(JSON.stringify(stored.users[foreignUid])).toBe(JSON.stringify(foreignRecord));
	expect(stored.currentuser).toBe(pickedUid);
	expect(sessionStorage.getItem("currentuser")).toBe(pickedUid);
	// And the seam's own record stands byte-identical.
	expect(JSON.stringify(stored.users[pickedUid])).toBe(JSON.stringify(record));
	expect(machloketWarns(warn)).toEqual([]);
});

it("a foreign write before an adopting switch survives the adoption's re-read (R8)", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "adoptwin@example.test";
	const oldUid = uid(email, "old.adoptwin.test");
	const newUid = uid(email, "new.adoptwin.test");
	const live = new Specialuser({
		serverurls: urls("old.adoptwin.test"),
		email,
		token: "adopt-token",
	});
	const adoptedPayload = JSON.parse(
		JSON.stringify({...live.json, serverurls: urls("new.adoptwin.test")}),
	);
	seed(
		{[newUid]: adoptedPayload},
		{[oldUid]: {to: newUid, serverurls: urls("new.adoptwin.test"), token: "adopt-token", at: 1}},
	);
	localStorage.setItem("channelDraftsV1", JSON.stringify({[`${oldUid}:42`]: "hello draft"}));
	const foreignUid = uid("foreign@example.test", "foreign.test");
	const foreignRecord = {
		serverurls: urls("foreign.test"),
		email: "foreign@example.test",
		token: "foreign-token",
		id: "f-id",
		loggedin: true,
	};
	const foreignBlob = JSON.parse(localStorage.getItem("userinfos")!);
	foreignBlob.users[foreignUid] = foreignRecord;
	// Same ordering note as the pointer-path pin above.
	queueMicrotask(() => localStorage.setItem("userinfos", JSON.stringify(foreignBlob)));

	await persistAccountSwitch(oldUid);

	const stored = JSON.parse(localStorage.getItem("userinfos")!);
	// The foreign record survived the adoption's write and the pointer write's re-read.
	expect(JSON.stringify(stored.users[foreignUid])).toBe(JSON.stringify(foreignRecord));
	// The healthy adoption still landed its own payload byte-identical.
	expect(JSON.stringify(stored.users[newUid])).toBe(JSON.stringify(adoptedPayload));
	expect(stored.users[oldUid]).toBeUndefined();
	expect(sessionStorage.getItem("currentuser")).toBe(newUid);
	// The drafts followed the adoption.
	const drafts = JSON.parse(localStorage.getItem("channelDraftsV1")!);
	expect(drafts[`${newUid}:42`]).toBe("hello draft");
	expect(drafts[`${oldUid}:42`]).toBeUndefined();
	expect(machloketWarns(warn)).toEqual([]);
});

const quota = () => new DOMException("The quota has been exceeded.", "QuotaExceededError");

it("a refused adoption write resolves the switch pointer-only (seam catches D2's refusal throw)", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "refuseadopt@example.test";
	const oldUid = uid(email, "old.refuseadopt.test");
	const newUid = uid(email, "new.refuseadopt.test");
	// The R8 adoption pin's shape, plus the mover's record PRESENT at the moved-to key: the
	// walk exits at one hop with the record there, the live anchor-matched instance adopts,
	// and the adoption's store write hits a full store (the R5 pattern's scoped refusal:
	// only localStorage userinfos writes refuse; the sessionStorage pick still lands).
	const live = new Specialuser({
		serverurls: urls("old.refuseadopt.test"),
		email,
		token: "refuseadopt-token",
	});
	const adoptedPayload = JSON.parse(
		JSON.stringify({...live.json, serverurls: urls("new.refuseadopt.test")}),
	);
	seed(
		{[newUid]: adoptedPayload},
		{
			[oldUid]: {
				to: newUid,
				serverurls: urls("new.refuseadopt.test"),
				token: "refuseadopt-token",
				at: 1,
			},
		},
	);
	const rawBefore = localStorage.getItem("userinfos");
	const realSetItem = Storage.prototype.setItem;
	let userinfosWrites = 0;
	vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
		if (this === localStorage && key === "userinfos") {
			userinfosWrites++;
			throw quota();
		}
		return realSetItem.call(this, key, value);
	});

	// Today this rejects with D2's QuotaExceededError DOMException — the switcher would stay
	// stuck on its loading screen with no session.
	const resolved = await persistAccountSwitch(oldUid);

	expect(resolved).toBe(newUid);
	// The adoption's store write was attempted while the mock was armed.
	expect(userinfosWrites).toBeGreaterThanOrEqual(1);
	// The live instance moved in memory: identity always moves, even on a refused write.
	expect(live.uid).toBe(newUid);
	expect(live.json.serverurls.wellknown).toBe("https://new.refuseadopt.test");
	// The pick landed (sessionStorage writes pass the scoped mock).
	expect(sessionStorage.getItem("currentuser")).toBe(newUid);
	// The raw persisted bytes are unchanged: the mover's record stands at the moved-to key,
	// the old key stays absent, and the refusal left the raw store alone.
	expect(localStorage.getItem("userinfos")).toBe(rawBefore);
	const raw = JSON.parse(localStorage.getItem("userinfos")!);
	expect(JSON.stringify(raw.users[newUid])).toBe(JSON.stringify(adoptedPayload));
	expect(raw.users[oldUid]).toBeUndefined();
	// The seam's own warn fired.
	expect(
		machloketWarns(warn).some((call) =>
			String(call[0]).includes("the re-keyed account save was refused"),
		),
	).toBe(true);
});

it("step 3 in the degenerate chain case returns the picked uid it wrote", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "degenchain@example.test";
	const oldUid = uid(email, "old.degenchain.test");
	const newUid = uid(email, "new.degenchain.test");
	// Writable store; the walk ends resolved = newUid (hops 1) onto an ABSENT record with no
	// entry from it and no live instance — so no adoption runs and step 3 writes the picked
	// uid. The return must be the uid it wrote, not the walked-to key the store lacks.
	seed(
		{},
		{[oldUid]: {to: newUid, serverurls: urls("new.degenchain.test"), token: "degen-token", at: 1}},
	);
	Localuser.users.users[oldUid] = {
		serverurls: urls("old.degenchain.test"),
		email,
		token: "degen-token",
	};
	try {
		const resolved = await persistAccountSwitch(oldUid);

		// The picked uid — what every pointer names — not the walked-to newUid (today's red).
		expect(resolved).toBe(oldUid);
		expect(sessionStorage.getItem("currentuser")).toBe(oldUid);
		// The bounded write landed: the snapshot's record sits at the picked uid, with the
		// store's pick on it.
		const stored = JSON.parse(localStorage.getItem("userinfos")!);
		expect(stored.users[oldUid].token).toBe("degen-token");
		expect(stored.currentuser).toBe(oldUid);
		expect(
			machloketWarns(warn).some((call) => String(call[0]).includes("the store does not hold")),
		).toBe(true);
	} finally {
		delete Localuser.users.users[oldUid];
	}
});

it("a pick in a refused re-key window is judged at its own keys: an old tombstone at its unlanded key does not refuse it while its store key is live (D8)", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "winpick@example.test";
	const storeKey = uid(email, "a.winpick.test");
	const pickedUid = uid(email, "b.winpick.test");
	localStorage.setItem(
		"userinfos",
		JSON.stringify({
			currentuser: null,
			users: {[storeKey]: {serverurls: urls("a.winpick.test"), email, token: "winpick-token"}},
			removals: {[pickedUid]: {at: 1}},
		}),
	);
	const picked = new Specialuser({
		serverurls: urls("b.winpick.test"),
		email,
		token: "winpick-token",
	});
	picked.storeKeyUid = storeKey;
	Localuser.users.users[pickedUid] = picked;

	let result: Awaited<ReturnType<typeof persistAccountSwitch>>;
	try {
		result = await persistAccountSwitch(pickedUid);
	} finally {
		delete Localuser.users.users[pickedUid];
	}

	expect(result).not.toEqual({refused: "ended-elsewhere"});
	// D4 step 3 landed a live record at pickedUid, so the old tombstone there must be cleared
	// (D8 item 1 invariant).
	const stored = JSON.parse(localStorage.getItem("userinfos")!);
	expect(stored.removals?.[pickedUid]).toBeUndefined();
});

it("a pick in a refused re-key window whose store key was logged out refuses and writes nothing (D8)", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "winend@example.test";
	const storeKey = uid(email, "a.winend.test");
	const pickedUid = uid(email, "b.winend.test");
	const seedBlob = JSON.stringify({currentuser: null, users: {}, removals: {[storeKey]: {at: 1}}});
	localStorage.setItem("userinfos", seedBlob);
	const picked = new Specialuser({serverurls: urls("b.winend.test"), email, token: "winend-token"});
	picked.storeKeyUid = storeKey;
	Localuser.users.users[pickedUid] = picked;

	let result: Awaited<ReturnType<typeof persistAccountSwitch>>;
	try {
		result = await persistAccountSwitch(pickedUid);
	} finally {
		delete Localuser.users.users[pickedUid];
	}

	expect(result).toEqual({refused: "ended-elsewhere"});
	expect(localStorage.getItem("userinfos")).toBe(seedBlob);
});

it("uses the caller's own storeKeyUid (even undefined) instead of a snapshot slot overwritten by another live instance (D8)", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "snapover@example.test";
	const liveStoreKey = uid(email, "a.snapover.test");
	const pickedUid = uid(email, "b.snapover.test");
	// Account B was logged out (absent + tombstoned); another live instance at A entered a
	// refused re-key window A -> B and overwrote Localuser.users.users[B].
	const seedBlob = JSON.stringify({
		currentuser: null,
		users: {
			[liveStoreKey]: {serverurls: urls("a.snapover.test"), email, token: "live-a-token"},
		},
		removals: {[pickedUid]: {at: 1}},
	});
	localStorage.setItem("userinfos", seedBlob);
	sessionStorage.removeItem("currentuser");
	const picked = new Specialuser({
		serverurls: urls("b.snapover.test"),
		email,
		token: "ended-b-token",
	});
	const impostor = new Specialuser({
		serverurls: urls("b.snapover.test"),
		email,
		token: "live-a-token",
	});
	impostor.storeKeyUid = liveStoreKey;
	Localuser.users.users[pickedUid] = impostor;

	let result: Awaited<ReturnType<typeof persistAccountSwitch>>;
	try {
		// The caller picked the original B instance whose own storeKeyUid is undefined.
		result = await persistAccountSwitch(pickedUid, {picked});
	} finally {
		delete Localuser.users.users[pickedUid];
	}

	expect(result).toEqual({refused: "ended-elsewhere"});
	expect(localStorage.getItem("userinfos")).toBe(seedBlob);
	expect(sessionStorage.getItem("currentuser")).toBeNull();
});

it("step 3 writes the caller's picked Specialuser instead of an impostor occupying Localuser.users.users[pickedUid] (D8)", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "step3over@example.test";
	const pickedUid = uid(email, "b.step3over.test");
	// Store holds no record at pickedUid (and no tombstone): D4 step 3 lands the picked
	// account. Another live instance overwrote Localuser.users.users[pickedUid].
	seed({});
	const picked = new Specialuser({
		serverurls: urls("b.step3over.test"),
		email,
		token: "picked-token",
	});
	const impostor = new Specialuser({
		serverurls: urls("b.step3over.test"),
		email,
		token: "impostor-token",
	});
	Localuser.users.users[pickedUid] = impostor;

	let result: Awaited<ReturnType<typeof persistAccountSwitch>>;
	try {
		result = await persistAccountSwitch(pickedUid, {picked});
	} finally {
		delete Localuser.users.users[pickedUid];
	}

	expect(result).toBe(pickedUid);
	const stored = JSON.parse(localStorage.getItem("userinfos")!);
	expect(stored.users[pickedUid].token).toBe("picked-token");
	expect(stored.currentuser).toBe(pickedUid);
});

it("step 3 on a readable store for a live refused-window pick lands the caller's picked Specialuser and clears removals[pickedUid], never the slot impostor (D8)", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "winover@example.test";
	const liveStoreKey = uid(email, "a.winover.test");
	const pickedUid = uid(email, "b.winover.test");
	localStorage.setItem(
		"userinfos",
		JSON.stringify({
			currentuser: null,
			users: {[liveStoreKey]: {serverurls: urls("a.winover.test"), email, token: "picked-token"}},
			removals: {[pickedUid]: {at: 1}},
		}),
	);
	const picked = new Specialuser({
		serverurls: urls("b.winover.test"),
		email,
		token: "picked-token",
	});
	picked.storeKeyUid = liveStoreKey;
	const impostor = new Specialuser({
		serverurls: urls("b.winover.test"),
		email,
		token: "impostor-token",
	});
	Localuser.users.users[pickedUid] = impostor;

	let result: Awaited<ReturnType<typeof persistAccountSwitch>>;
	try {
		result = await persistAccountSwitch(pickedUid, {picked});
	} finally {
		delete Localuser.users.users[pickedUid];
	}

	expect(result).toBe(pickedUid);
	const stored = JSON.parse(localStorage.getItem("userinfos")!);
	expect(stored.users[pickedUid].token).toBe("picked-token");
	expect(stored.users[liveStoreKey]).toBeUndefined();
	expect(stored.removals?.[pickedUid]).toBeUndefined();
	expect(picked.storeKeyUid).toBeUndefined();
});

it("TASK-226: step 3 keeps storeKeyUid armed when the refused-window switch write is refused", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "winrefuse@example.test";
	const liveStoreKey = uid(email, "a.winrefuse.test");
	const pickedUid = uid(email, "b.winrefuse.test");
	localStorage.setItem(
		"userinfos",
		JSON.stringify({
			currentuser: null,
			users: {[liveStoreKey]: {serverurls: urls("a.winrefuse.test"), email, token: "picked-token"}},
		}),
	);
	const picked = new Specialuser({
		serverurls: urls("b.winrefuse.test"),
		email,
		token: "picked-token",
	});
	picked.storeKeyUid = liveStoreKey;

	const realSetItem = Storage.prototype.setItem;
	vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
		if (this === localStorage && key === "userinfos") {
			throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
		}
		return realSetItem.call(this, key, value);
	});

	const result = await persistAccountSwitch(pickedUid, {picked});
	expect(result).toBe(pickedUid);
	expect(picked.storeKeyUid).toBe(liveStoreKey);
	// Raw store untouched on refusal.
	expect(JSON.parse(localStorage.getItem("userinfos")!).users[liveStoreKey]).toBeDefined();
});

it("D8 L-B: step 3 on an unreadable store writes opts.picked instead of an impostor in Localuser.users", async () => {
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "unreadable@example.test";
	const pickedUid = uid(email, "unreadable.test");
	localStorage.setItem("userinfos", "{corrupt");

	const picked = new Specialuser({
		serverurls: urls("unreadable.test"),
		email,
		token: "picked-token",
	});
	const impostor = new Specialuser({
		serverurls: urls("unreadable.test"),
		email,
		token: "impostor-token",
	});
	Localuser.users.users[pickedUid] = impostor;

	let result: Awaited<ReturnType<typeof persistAccountSwitch>>;
	try {
		result = await persistAccountSwitch(pickedUid, {picked});
	} finally {
		delete Localuser.users.users[pickedUid];
	}

	expect(result).toBe(pickedUid);
	const stored = JSON.parse(localStorage.getItem("userinfos")!);
	expect(stored.users[pickedUid]?.token).toBe("picked-token");
	expect(stored.currentuser).toBe(pickedUid);
});

it("uses opts.picked.uid throughout when the picked Specialuser re-keyed before the seam resumed (D8)", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "rekeymid@example.test";
	const oldUid = uid(email, "old.rekeymid.test");
	const newUid = uid(email, "new.rekeymid.test");
	// Store holds neither key (e.g. refused-window move before the import resolved): D4 step 3
	// must land opts.picked and point currentuser/sessionStorage at opts.picked.uid (newUid),
	// never leave a dangling currentuser pointing at the stale oldUid with no stored record.
	seed({});
	const picked = new Specialuser({
		serverurls: urls("new.rekeymid.test"),
		email,
		token: "picked-token",
	});

	const result = await persistAccountSwitch(oldUid, {picked});

	expect(result).toBe(newUid);
	const stored = JSON.parse(localStorage.getItem("userinfos")!);
	expect(stored.users[newUid]?.token).toBe("picked-token");
	expect(stored.users[oldUid]).toBeUndefined();
	expect(stored.currentuser).toBe(newUid);
	expect(sessionStorage.getItem("currentuser")).toBe(newUid);
});

it("refuses a switch for an already-ended picked Specialuser even after another tab re-logged in at the same uid (D8)", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "endedrelogin@example.test";
	const pickedUid = uid(email, "endedrelogin.test");
	seed({
		[pickedUid]: {serverurls: urls("endedrelogin.test"), email, token: "ended-token"},
	});
	const picked = new Specialuser({
		serverurls: urls("endedrelogin.test"),
		email,
		token: "ended-token",
	});
	// End the picked instance in this tab (registers it in endedInstances).
	await picked.remove();
	// Another tab then re-logs in at the same uid: a live record stands in the store with no
	// tombstone, yet the caller still holds the dead `picked` instance.
	const reloginBlob = JSON.stringify({
		currentuser: null,
		users: {
			[pickedUid]: {
				serverurls: urls("endedrelogin.test"),
				email,
				token: "fresh-relogin-token",
				loggedin: true,
			},
		},
	});
	localStorage.setItem("userinfos", reloginBlob);
	sessionStorage.removeItem("currentuser");

	const result = await persistAccountSwitch(pickedUid, {picked});

	expect(result).toEqual({refused: "ended-elsewhere"});
	expect(localStorage.getItem("userinfos")).toBe(reloginBlob);
	expect(sessionStorage.getItem("currentuser")).toBeNull();
});

it("TASK-224: refuses a refused-window pick superseded by a newer login at its store key without mutating Localuser.users.currentuser", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "winsuper@example.test";
	const storeKey = uid(email, "old.winsuper.test");
	const pickedUid = uid(email, "new.winsuper.test");
	const seeded = JSON.stringify({
		currentuser: storeKey,
		users: {
			[storeKey]: {
				serverurls: urls("old.winsuper.test"),
				email,
				token: "fresh-relogin-token",
				login_gen: "200-fresh",
			},
		},
	});
	localStorage.setItem("userinfos", seeded);
	sessionStorage.removeItem("currentuser");
	const prevCurrent = Localuser.users.currentuser;
	Localuser.users.currentuser = storeKey;

	const picked = new Specialuser({
		serverurls: urls("new.winsuper.test"),
		email,
		token: "stale-dead-token",
		login_gen: "100-old",
	});
	picked.storeKeyUid = storeKey;

	let result: Awaited<ReturnType<typeof persistAccountSwitch>>;
	try {
		result = await persistAccountSwitch(pickedUid, {picked});
		expect(result).toEqual({refused: "session-superseded"});
		expect(Localuser.users.currentuser).toBe(storeKey);
		expect(localStorage.getItem("userinfos")).toBe(seeded);
		expect(sessionStorage.getItem("currentuser")).toBeNull();
		expect(machloketWarns(warn)).toHaveLength(0);
	} finally {
		Localuser.users.currentuser = prevCurrent;
	}
});

it("PR #316(5): D4 step 3 moving a refused-window pick off windowKey records a rekeys[windowKey] ledger entry for other tabs", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "winledger@example.test";
	const windowKey = uid(email, "old.winledger.test");
	const targetUid = uid(email, "new.winledger.test");
	localStorage.setItem(
		"userinfos",
		JSON.stringify({
			currentuser: windowKey,
			users: {
				[windowKey]: {
					serverurls: urls("old.winledger.test"),
					email,
					token: "shared-token",
					id: "user-win",
				},
			},
		}),
	);

	// Tab A holds the refused-window pick moved in memory to targetUid while raw store sits at windowKey.
	const picked = new Specialuser({
		serverurls: urls("new.winledger.test"),
		email,
		token: "shared-token",
		id: "user-win",
	});
	picked.storeKeyUid = windowKey;

	const result = await persistAccountSwitch(targetUid, {picked});
	expect(result).toBe(targetUid);
	const stored = JSON.parse(localStorage.getItem("userinfos")!);
	expect(stored.users[windowKey]).toBeUndefined();
	expect(stored.users[targetUid]?.token).toBe("shared-token");
	expect(stored.rekeys?.[windowKey]).toMatchObject({
		to: targetUid,
		id: "user-win",
	});

	// Tab B still holding the old windowKey converges via the ledger on its next save instead of
	// resurrecting a duplicate record at windowKey.
	const staleTab = new Specialuser({
		serverurls: urls("old.winledger.test"),
		email,
		token: "shared-token",
		id: "user-win",
	});
	staleTab.username = "FromTabB";
	const afterTabB = JSON.parse(localStorage.getItem("userinfos")!);
	expect(afterTabB.users[windowKey]).toBeUndefined();
	expect(afterTabB.users[targetUid]?.username).toBe("FromTabB");
});
