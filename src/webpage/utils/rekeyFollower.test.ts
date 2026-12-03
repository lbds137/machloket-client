import {afterEach, expect, it, vi} from "vitest";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("../localuser");
const {
	Specialuser,
	handleRekeyStorageEvent,
	moveChannelDraftKeys,
	rekeyFollowerRegisteredForTests,
	resetFoldWarnsForTests,
	resetInMemoryMovesForTests,
} = await import("./utils.js");
const {resetSettingOverlayForTests} = await import("./storage/settingOverlay");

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

const storedUsers = () => JSON.parse(localStorage.getItem("userinfos")!).users ?? {};
const storedRekeys = () => JSON.parse(localStorage.getItem("userinfos")!).rekeys ?? {};

/** Drives the D3 follower the way a foreign tab's landed write does. The event itself is a
 * hint only (the handler reads the store fresh); any userinfos-carrying event drives the same
 * pass. */
const drive = () =>
	handleRekeyStorageEvent(new StorageEvent("storage", {key: "userinfos", newValue: "{}"}));

const storedUserinfos = localStorage.getItem("userinfos");
const storedDrafts = localStorage.getItem("channelDraftsV1");
afterEach(() => {
	vi.restoreAllMocks();
	if (storedUserinfos !== null) localStorage.setItem("userinfos", storedUserinfos);
	else localStorage.removeItem("userinfos");
	if (storedDrafts !== null) localStorage.setItem("channelDraftsV1", storedDrafts);
	else localStorage.removeItem("channelDraftsV1");
	sessionStorage.removeItem("currentuser");
	// A refused write leaves the refused blob in the session overlay and readItem prefers it:
	// without this, the next test's reads would see a leftover map, not its seed.
	resetSettingOverlayForTests();
	// The pass's warns dedupe once per page; without this, one test's warn would silence the
	// next test's identical one.
	resetFoldWarnsForTests();
	// The mover heal arms memory per landed adoption; without this, one test's mover would
	// heal inside the next test's interleave fixture.
	resetInMemoryMovesForTests();
});

it("a live stale instance converges when the fold's storage event arrives, so its drafts are visible again", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "vis@example.test";
	const oldUid = uid(email, "old.vis.test");
	const newUid = uid(email, "new.vis.test");
	const ch = "1234567890";
	seed(
		{
			[newUid]: {
				serverurls: urls("new.vis.test"),
				email,
				token: "mover-token",
				id: "same-id",
				loggedin: true,
			},
		},
		{
			[oldUid]: {
				to: newUid,
				serverurls: urls("new.vis.test"),
				id: "same-id",
				token: null,
				at: 1,
			},
		},
	);
	localStorage.setItem("channelDraftsV1", JSON.stringify({[newUid + ":" + ch]: "moved draft"}));
	const stale = new Specialuser({
		serverurls: urls("old.vis.test"),
		email,
		token: "stale-token",
		id: "same-id",
	});

	drive();

	// The red hinge is the convergence itself: Channel.draftStorageId is
	// `${localuser.userinfo.uid}:${channelId}` (channel.ts), derived LIVE from this uid — the
	// instance's uid is still the old key O while the fold moved the drafts to N, which is
	// exactly why the tab reads empty drafts. Once the uid moves, the draft consequence
	// follows from the derivation.
	expect(stale.uid).toBe(newUid);
	const drafts = JSON.parse(localStorage.getItem("channelDraftsV1")!);
	expect(drafts[newUid + ":" + ch]).toBe("moved draft");
	expect(Object.keys(drafts).some((key) => key.startsWith(oldUid + ":"))).toBe(false);
});

it("a draft typed after the convergence cannot be overwritten by a later adoption-hook pass", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "guard@example.test";
	const oldUid = uid(email, "old.guard.test");
	const newUid = uid(email, "new.guard.test");
	const ch = "1234567890";
	seed(
		{
			[newUid]: {
				serverurls: urls("new.guard.test"),
				email,
				token: "mover-token",
				id: "same-id",
				loggedin: true,
			},
		},
		{
			[oldUid]: {
				to: newUid,
				serverurls: urls("new.guard.test"),
				id: "same-id",
				token: null,
				at: 1,
			},
		},
	);
	localStorage.setItem("channelDraftsV1", JSON.stringify({[newUid + ":" + ch]: "moved draft"}));
	const stale = new Specialuser({
		serverurls: urls("old.guard.test"),
		email,
		token: "stale-token",
		id: "same-id",
	});

	drive();

	// The shared red hinge: without the convergence the typing below lands under O.
	expect(stale.uid).toBe(newUid);

	// The composer typing: the drafts map is written under the instance's CURRENT uid, read
	// at write time exactly as Channel's setStoredDraft derives it live.
	const drafts = JSON.parse(localStorage.getItem("channelDraftsV1")!);
	drafts[`${stale.uid}:${ch}`] = "typed after convergence";
	localStorage.setItem("channelDraftsV1", JSON.stringify(drafts));
	const bytesAtTyping = localStorage.getItem("channelDraftsV1")!;

	// The distinguishing mid-sequence assertion: without the fix the typing lands under O and
	// creates exactly this key — the O-prefix key the later hook pass would move over N's.
	expect(Object.keys(drafts).some((key) => key.startsWith(oldUid + ":"))).toBe(false);
	expect(drafts[`${stale.uid}:${ch}`]).toBe("typed after convergence");

	// What a later adoption's hook would fire: with no O-prefix key in the map this is the
	// no-op the fix buys — the N draft typed after convergence survives it byte-identically.
	// (Without convergence the pass overwrites the N draft with the O-typed one.)
	moveChannelDraftKeys(oldUid, newUid, "moved-wins");
	expect(localStorage.getItem("channelDraftsV1")).toBe(bytesAtTyping);
});

it("stale-tab convergence goes through the ledger only — the store bytes are unchanged, no warn", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "bytes@example.test";
	const oldUid = uid(email, "old.bytes.test");
	const newUid = uid(email, "new.bytes.test");
	const seedString = JSON.stringify({
		currentuser: null,
		users: {
			[newUid]: {
				serverurls: urls("new.bytes.test"),
				email,
				token: "mover-token",
				id: "same-id",
				loggedin: true,
			},
		},
		rekeys: {
			[oldUid]: {
				to: newUid,
				serverurls: urls("new.bytes.test"),
				id: "same-id",
				token: null,
				at: 1,
			},
		},
	});
	localStorage.setItem("userinfos", seedString);
	const stale = new Specialuser({
		serverurls: urls("old.bytes.test"),
		email,
		token: "stale-token",
		id: "same-id",
	});

	drive();

	expect(stale.uid).toBe(newUid);
	// The entry path writes nothing: the authority's record was already in place, and a
	// converged state that wrote would fire storage events in every other tab.
	expect(localStorage.getItem("userinfos")).toBe(seedString);
	// No warn about THIS account on the happy path (the pass may warn about live instances
	// left over from earlier tests in this file, whose uids this seed does not hold).
	const relevant = warn.mock.calls.filter((call) =>
		call.some((arg) => typeof arg === "string" && arg.includes(email)),
	);
	expect(relevant).toEqual([]);
});

it("no ledger entry → no action: the instance stays put and the pass warns", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "noentry@example.test";
	const oldUid = uid(email, "old.noentry.test");
	const newUid = uid(email, "new.noentry.test");
	seed({
		[newUid]: {
			serverurls: urls("new.noentry.test"),
			email,
			token: "mover-token",
			id: "same-id",
			loggedin: true,
		},
	});
	const stale = new Specialuser({
		serverurls: urls("old.noentry.test"),
		email,
		token: "stale-token",
		id: "same-id",
	});

	drive();

	// No entry means ambiguous-or-removed: warn at most, touch nothing.
	expect(stale.uid).toBe(oldUid);
	expect(warn).toHaveBeenCalledWith(
		"machloket: live account's stored key is absent with no ledger entry; not converging",
		oldUid,
	);
});

it("the mover heal fires on the interleave signature only, and a second drive is a no-op", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "heal@example.test";
	const mover = new Specialuser({
		serverurls: urls("old.heal.test"),
		email,
		token: "mover-token",
		id: "same-id",
	});
	const oldUid = mover.uid;
	const newUid = uid(email, "new.heal.test");
	seed({
		[oldUid]: {
			serverurls: urls("old.heal.test"),
			email,
			token: "mover-token",
			id: "same-id",
			loggedin: true,
		},
	});

	// The landed adoption arms the mover memory.
	expect(mover.adoptMovedInstanceUrls({...urls("new.heal.test")})).toBe(true);

	// The erasing interleave: a stale write puts the OLD-key record back (same id) and
	// neither the new-key record nor the ledger survives it.
	localStorage.setItem(
		"userinfos",
		JSON.stringify({
			currentuser: null,
			users: {
				[oldUid]: {
					serverurls: urls("old.heal.test"),
					email,
					token: "mover-token",
					id: "same-id",
					loggedin: true,
				},
			},
		}),
	);

	drive();

	// The heal wrote the whole re-key back: the mover's OWN payload at the new key...
	expect(storedUsers()[newUid].token).toBe("mover-token");
	expect(storedUsers()[oldUid]).toBeUndefined();
	// ...and the ledger entry re-inserted (D1's atomicity, restored).
	expect(storedRekeys()[oldUid]).toMatchObject({to: newUid, id: "same-id"});
	const bytes = localStorage.getItem("userinfos");

	// Termination: the heal's write fires no local event, and every handler that does run
	// finds the signature false (the new key holds the record; the entry exists) — no write.
	drive();
	expect(localStorage.getItem("userinfos")).toBe(bytes);
});

it("the heal uses the armed anchor, not the instance's post-READY fields", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "armed@example.test";
	const mover = new Specialuser({
		serverurls: urls("old.armed.test"),
		email,
		token: "t-old",
	});
	const oldUid = mover.uid;
	const newUid = uid(email, "new.armed.test");
	seed({
		[oldUid]: {
			serverurls: urls("old.armed.test"),
			email,
			token: "t-old",
			loggedin: true,
		},
	});
	expect(mover.adoptMovedInstanceUrls({...urls("new.armed.test")})).toBe(true);

	// The tab reaches READY between the arm and the heal (raw json write: the id setter
	// would save): the heal must still key off the ARMED pre-READY anchor, not re-derive an
	// id-bearing anchor that can never match the pre-READY old-key record.
	mover.json.id = "late-id";

	// The interleave: an old-key record with no id and the armed token, no to-key record,
	// no ledger.
	localStorage.setItem(
		"userinfos",
		JSON.stringify({
			currentuser: null,
			users: {
				[oldUid]: {serverurls: urls("old.armed.test"), email, token: "t-old", loggedin: true},
			},
		}),
	);

	drive();

	// The heal fired despite the instance's post-READY id...
	expect(storedUsers()[newUid]).toBeDefined();
	expect(storedUsers()[oldUid]).toBeUndefined();
	// ...and the re-inserted entry carries the anchor's move-time fields: id-less, with the
	// armed token (what adoption originally wrote).
	expect(storedRekeys()[oldUid]).toMatchObject({to: newUid, token: "t-old"});
	expect("id" in storedRekeys()[oldUid]).toBe(false);
});

it("an id-less (pre-READY) mover heals through the token fallback", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "preready@example.test";
	const mover = new Specialuser({
		serverurls: urls("old.preready.test"),
		email,
		token: "pre-ready-token",
	});
	const oldUid = mover.uid;
	const newUid = uid(email, "new.preready.test");
	seed({
		[oldUid]: {
			serverurls: urls("old.preready.test"),
			email,
			token: "pre-ready-token",
			loggedin: true,
		},
	});

	expect(mover.adoptMovedInstanceUrls({...urls("new.preready.test")})).toBe(true);

	// The ledger-less erasure puts back an old-key record with that token and no id.
	localStorage.setItem(
		"userinfos",
		JSON.stringify({
			currentuser: null,
			users: {
				[oldUid]: {
					serverurls: urls("old.preready.test"),
					email,
					token: "pre-ready-token",
					loggedin: true,
				},
			},
		}),
	);

	drive();

	expect(storedUsers()[newUid].token).toBe("pre-ready-token");
	expect(storedUsers()[oldUid]).toBeUndefined();
	expect(storedRekeys()[oldUid]).toMatchObject({to: newUid, token: "pre-ready-token"});
});

it("a logged-out mover's armed heal cannot be re-armed by a stale tab's re-add", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "disarm@example.test";
	const mover = new Specialuser({
		serverurls: urls("old.disarm.test"),
		email,
		token: "mover-token",
		id: "same-id",
	});
	const oldUid = mover.uid;
	const newUid = uid(email, "new.disarm.test");
	seed({
		[oldUid]: {
			serverurls: urls("old.disarm.test"),
			email,
			token: "mover-token",
			id: "same-id",
			loggedin: true,
		},
	});
	expect(mover.adoptMovedInstanceUrls({...urls("new.disarm.test")})).toBe(true);

	// The same tab logs the account out: the writer never receives its own storage event,
	// so the both-absent spend never runs for it — remove() itself must disarm the memory.
	mover.remove();
	expect(storedUsers()).toEqual({});

	// The stale tab's re-add (D7's accepted semantics): the old-key record back, same
	// id/token, no ledger, no new-key record — the full interleave signature on its face.
	const reAdd = {
		currentuser: null,
		users: {
			[oldUid]: {
				serverurls: urls("old.disarm.test"),
				email,
				token: "mover-token",
				id: "same-id",
				loggedin: true,
			},
		},
	};
	localStorage.setItem("userinfos", JSON.stringify(reAdd));

	drive();

	// No heal: the logged-out account is not laundered back onto the moved-to key. The
	// re-added record stays exactly as written, with no new-key record and no ledger entry.
	expect(storedUsers()).toEqual(reAdd.users);
	expect(storedUsers()[newUid]).toBeUndefined();
	expect(storedRekeys()).toEqual({});
});

it("an id-less heal does not fire when the old-key record's token differs (D7 residual)", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "residual@example.test";
	const mover = new Specialuser({
		serverurls: urls("old.residual.test"),
		email,
		token: "pre-ready-token",
	});
	const oldUid = mover.uid;
	const newUid = uid(email, "new.residual.test");
	seed({
		[oldUid]: {
			serverurls: urls("old.residual.test"),
			email,
			token: "pre-ready-token",
			loggedin: true,
		},
	});
	expect(mover.adoptMovedInstanceUrls({...urls("new.residual.test")})).toBe(true);

	localStorage.setItem(
		"userinfos",
		JSON.stringify({
			currentuser: null,
			users: {
				[oldUid]: {
					serverurls: urls("old.residual.test"),
					email,
					token: "another-session-token",
					loggedin: true,
				},
			},
		}),
	);

	drive();

	// An id-less move whose token no longer matches cannot be told from an unrelated record:
	// no heal, nothing resurrected, the mover's uid state unchanged.
	expect(Object.keys(storedUsers())).toEqual([oldUid]);
	expect(storedUsers()[oldUid].token).toBe("another-session-token");
	expect(storedRekeys()[oldUid]).toBeUndefined();
	expect(mover.uid).toBe(newUid);
});

it("both keys absent is the logout shape: nothing resurrects, and the spent memory stays spent", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "logout@example.test";
	const mover = new Specialuser({
		serverurls: urls("old.logout.test"),
		email,
		token: "mover-token",
		id: "same-id",
	});
	const oldUid = mover.uid;
	seed({
		[oldUid]: {
			serverurls: urls("old.logout.test"),
			email,
			token: "mover-token",
			id: "same-id",
			loggedin: true,
		},
	});
	expect(mover.adoptMovedInstanceUrls({...urls("new.logout.test")})).toBe(true);

	// A logout removed the account: neither key, no ledger.
	localStorage.setItem("userinfos", JSON.stringify({currentuser: null, users: {}}));

	drive();

	// Half one: nothing resurrected (a logout must not be laundered back into a session).
	expect(storedUsers()).toEqual({});

	// Half two: the memory was spent on the removal shape — restoring the old key and
	// driving again still heals nothing.
	localStorage.setItem(
		"userinfos",
		JSON.stringify({
			currentuser: null,
			users: {
				[oldUid]: {
					serverurls: urls("old.logout.test"),
					email,
					token: "mover-token",
					id: "same-id",
					loggedin: true,
				},
			},
		}),
	);
	drive();
	expect(Object.keys(storedUsers())).toEqual([oldUid]);
	expect(storedRekeys()[oldUid]).toBeUndefined();
});

it("a null newValue and other keys are ignored: no convergence, store untouched", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "nullnew@example.test";
	const oldUid = uid(email, "old.nullnew.test");
	const newUid = uid(email, "new.nullnew.test");
	const seedString = JSON.stringify({
		currentuser: null,
		users: {
			[newUid]: {
				serverurls: urls("new.nullnew.test"),
				email,
				token: "mover-token",
				id: "same-id",
				loggedin: true,
			},
		},
		rekeys: {
			[oldUid]: {
				to: newUid,
				serverurls: urls("new.nullnew.test"),
				id: "same-id",
				token: null,
				at: 1,
			},
		},
	});
	localStorage.setItem("userinfos", seedString);
	const stale = new Specialuser({
		serverurls: urls("old.nullnew.test"),
		email,
		token: "stale-token",
		id: "same-id",
	});

	// A removal of the whole key: null newValue.
	handleRekeyStorageEvent(new StorageEvent("storage", {key: "userinfos", newValue: null}));
	expect(stale.uid).toBe(oldUid);
	expect(localStorage.getItem("userinfos")).toBe(seedString);

	// Any other key's event, with content.
	handleRekeyStorageEvent(
		new StorageEvent("storage", {key: "something-else", newValue: '{"users":{}}'}),
	);
	expect(stale.uid).toBe(oldUid);
	expect(localStorage.getItem("userinfos")).toBe(seedString);
});

it("the storage-follower registration is absent under VITEST", () => {
	// Module-scope storage listeners cross-fire between Vitest's concurrently running
	// browser test files; the production-only seam must not have registered.
	expect(rekeyFollowerRegisteredForTests()).toBe(false);
});
