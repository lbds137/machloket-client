import {afterEach, expect, it, vi} from "vitest";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("../localuser");
const {Specialuser, getBulkUsers, invalidateAccount} = await import("./utils.js");
const {cookieModeHosts} = await import("./accountHeaders.js");
const {resetSettingOverlayForTests} = await import("./storage/settingOverlay");

const quota = () => new DOMException("The quota has been exceeded.", "QuotaExceededError");

/** Normalised instance URLs (idempotent under the app's normalisation) for `host`. */
function urls(host: string) {
	return {
		api: `https://${host}/v9`,
		cdn: `https://${host}/cdn`,
		gateway: `wss://${host}/gateway`,
		wellknown: `https://${host}`,
	};
}

const uid = (email: string, wellknown: string) => email + wellknown;

function seed(users: Record<string, unknown>, rekeys?: Record<string, unknown>) {
	localStorage.setItem(
		"userinfos",
		JSON.stringify({currentuser: null, users, ...(rekeys ? {rekeys} : {})}),
	);
}

const storedUsers = () => JSON.parse(localStorage.getItem("userinfos")!).users ?? {};
const storedRekeys = () => JSON.parse(localStorage.getItem("userinfos")!).rekeys ?? {};

const storedUserinfos = localStorage.getItem("userinfos");
afterEach(() => {
	vi.restoreAllMocks();
	if (storedUserinfos !== null) localStorage.setItem("userinfos", storedUserinfos);
	else localStorage.removeItem("userinfos");
	// A refused write leaves the refused blob in the session overlay and readItem prefers it:
	// without this, the next test's reads would see a leftover map, not its seed.
	resetSettingOverlayForTests();
});

it("a stale tab's save converges onto the moved key instead of re-adding the old one", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "converge@example.test";
	const oldUid = uid(email, "https://old.converge.test");
	const newUid = uid(email, "https://new.converge.test");
	seed(
		{
			[newUid]: {
				serverurls: urls("new.converge.test"),
				email,
				token: "mover-token",
				id: "same-id",
				loggedin: true,
			},
		},
		{
			[oldUid]: {
				to: newUid,
				serverurls: urls("new.converge.test"),
				id: "same-id",
				token: null,
				at: 1,
			},
		},
	);
	const stale = new Specialuser({
		serverurls: urls("old.converge.test"),
		email,
		token: "stale-token",
		id: "same-id",
	});

	expect(stale.tryUpdateLocal()).toBe(true);

	// The duplicate assertion: today's code re-adds the old key; the guard must converge instead.
	expect(storedUsers()[oldUid]).toBeUndefined();
	// Live-save arrival wins: the stale tab's own payload (its token) replaced the incumbent's.
	expect(storedUsers()[newUid].token).toBe("stale-token");
	expect(storedUsers()[newUid].email).toBe(email);
	// The ledger entry survives its convergence (R3-1), identical — its `at` unchanged.
	expect(storedRekeys()[oldUid]).toMatchObject({to: newUid, at: 1});
	// A designed convergence is not a recovery duplicate: nothing warns at all.
	expect(warn).not.toHaveBeenCalled();
});

it("a refused ledger adoption surfaces as a store refusal and heals the fields to the new key (R2-5)", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "refused@example.test";
	const oldUid = uid(email, "https://old.refused.test");
	const newUid = uid(email, "https://new.refused.test");
	const moverStore = {guilds: {m: {note: "mover"}}};
	seed(
		{
			[newUid]: {
				serverurls: urls("new.refused.test"),
				email,
				token: "mover-token",
				id: "same-id",
				loggedin: true,
				localuserStore: moverStore,
			},
		},
		{
			[oldUid]: {
				to: newUid,
				serverurls: urls("new.refused.test"),
				id: "same-id",
				token: null,
				at: 1,
			},
		},
	);
	const stale = new Specialuser({
		serverurls: urls("old.refused.test"),
		email,
		token: "stale-token",
		id: "same-id",
		localuserStore: {guilds: {s: {note: "stale-marker"}}},
	});
	const realSetItem = Storage.prototype.setItem;
	vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
		// Refuse only the full-blob write carrying the stale payload; the heal write carries the
		// mover's stored localuserStore and lands.
		if (this === localStorage && key === "userinfos" && value.includes("stale-marker")) {
			throw quota();
		}
		return realSetItem.call(this, key, value);
	});

	// Named outcome: the guard surfaced adoption's refusal as the store refusal
	// tryUpdateLocal already handles, so saveFieldsQuietly's heal converged the fields.
	expect(stale.tryUpdateLocal()).toBe(false);
	const healed = storedUsers()[newUid];
	expect(healed.token).toBe("stale-token");
	expect(healed.serverurls).toEqual(urls("new.refused.test"));
	expect(healed.localuserStore).toEqual(moverStore);
	// No duplicate at either key (storeKeyUid semantics stay invisible on the raw store).
	expect(storedUsers()[oldUid]).toBeUndefined();
});

it("an already-resurrected duplicate re-keys at the next save (present-key branch)", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "resurrect@example.test";
	const oldUid = uid(email, "https://old.resurrect.test");
	const newUid = uid(email, "https://new.resurrect.test");
	seed(
		{
			[newUid]: {
				serverurls: urls("new.resurrect.test"),
				email,
				token: "mover-token",
				id: "same-id",
				loggedin: true,
			},
			// The duplicate was resurrected underneath us (a stale write landed before the guard).
			[oldUid]: {
				serverurls: urls("old.resurrect.test"),
				email,
				token: "stale-token",
				id: "same-id",
				loggedin: true,
			},
		},
		{
			[oldUid]: {
				to: newUid,
				serverurls: urls("new.resurrect.test"),
				id: "same-id",
				token: null,
				at: 1,
			},
		},
	);
	const stale = new Specialuser({
		serverurls: urls("old.resurrect.test"),
		email,
		token: "stale-token",
		id: "same-id",
	});

	expect(stale.tryUpdateLocal()).toBe(true);

	expect(storedUsers()[oldUid]).toBeUndefined();
	expect(storedUsers()[newUid].token).toBe("stale-token");
	expect(storedRekeys()[oldUid]).toMatchObject({to: newUid, at: 1});
	expect(warn).not.toHaveBeenCalled();
});

it("no ledger entry + anchor match elsewhere: no adoption, surviving record untouched, one warn", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "dual@example.test";
	const oldUid = uid(email, "https://old.dual.test");
	const newUid = uid(email, "https://new.dual.test");
	seed({
		[newUid]: {
			serverurls: urls("new.dual.test"),
			email,
			token: "mover-token",
			id: "same-id",
			loggedin: true,
		},
	});
	const stale = new Specialuser({
		serverurls: urls("old.dual.test"),
		email,
		token: "stale-token",
		id: "same-id",
	});

	expect(stale.tryUpdateLocal()).toBe(true);

	// The surviving record is not overwritten (no adoption through an anchor match alone).
	expect(storedUsers()[newUid].token).toBe("mover-token");
	// Today's behavior stands: the absent key is re-added.
	expect(storedUsers()[oldUid].token).toBe("stale-token");
	expect(warn).toHaveBeenCalledTimes(1);
});

it("no ledger entry + anchor match elsewhere, own key tombstoned: the save refuses (D8)", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "dualgone@example.test";
	const oldUid = uid(email, "https://old.dualgone.test");
	const newUid = uid(email, "https://new.dualgone.test");
	localStorage.setItem(
		"userinfos",
		JSON.stringify({
			currentuser: null,
			users: {
				[newUid]: {
					serverurls: urls("new.dualgone.test"),
					email,
					token: "mover-token",
					id: "same-id",
					loggedin: true,
				},
			},
			removals: {[oldUid]: {at: 1}},
		}),
	);
	const stale = new Specialuser({
		serverurls: urls("old.dualgone.test"),
		email,
		token: "stale-token",
		id: "same-id",
	});

	expect(stale.tryUpdateLocal()).toBe(false);

	// The logout at the old key stands: nothing re-adds it, and the other record is untouched.
	expect(storedUsers()[oldUid]).toBeUndefined();
	expect(storedUsers()[newUid].token).toBe("mover-token");
});

it("a plain absent key with no anchor match anywhere re-adds silently (removal shape)", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "plain@example.test";
	seed({
		"someone@plain.testhttps://new.plain.test": {
			serverurls: urls("new.plain.test"),
			email: "someone@plain.test",
			token: "other-token",
			id: "other-id",
			loggedin: true,
		},
	});
	const user = new Specialuser({
		serverurls: urls("old.plain.test"),
		email,
		token: "my-token",
	});

	expect(user.tryUpdateLocal()).toBe(true);

	expect(storedUsers()[user.uid].token).toBe("my-token");
	expect(warn).not.toHaveBeenCalled();
});

it("a present key holding a different id warns naming both ids and the save proceeds", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const user = new Specialuser({
		serverurls: urls("rotation.test"),
		email: "rot@example.test",
		token: "tok",
		id: "mine",
	});
	seed({
		[user.uid]: {
			serverurls: urls("rotation.test"),
			email: "rot@example.test",
			token: "old",
			id: "other-id",
			loggedin: true,
		},
	});

	expect(user.tryUpdateLocal()).toBe(true);

	// Token rotation needs unconditional present-key writes: the save landed.
	expect(storedUsers()[user.uid].token).toBe("tok");
	expect(storedUsers()[user.uid].id).toBe("mine");
	expect(warn).toHaveBeenCalledWith(
		"machloket: account save over a stored record with a different id",
		"mine",
		"other-id",
	);
});

it("the same-email rule: a record at the entry's target with another email is not converged onto", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "email@example.test";
	const otherEmail = "someone-else@example.test";
	const oldUid = uid(email, "https://old.email.test");
	const newUid = uid(email, "https://new.email.test");
	seed(
		{
			// Two independent instances can mint the same id: a different email at the target
			// key means the record there is not this account's moved record.
			[newUid]: {
				serverurls: urls("new.email.test"),
				email: otherEmail,
				token: "mover-token",
				id: "same-id",
				loggedin: true,
			},
		},
		{
			[oldUid]: {
				to: newUid,
				serverurls: urls("new.email.test"),
				id: "same-id",
				token: null,
				at: 1,
			},
		},
	);
	const stale = new Specialuser({
		serverurls: urls("old.email.test"),
		email,
		token: "stale-token",
		id: "same-id",
	});

	expect(stale.tryUpdateLocal()).toBe(true);

	// No convergence: the target record was not overwritten...
	expect(storedUsers()[newUid].token).toBe("mover-token");
	// ...and today's behavior stands (the save landed at the old key).
	expect(storedUsers()[oldUid].token).toBe("stale-token");
	expect(warn).toHaveBeenCalledWith(
		"machloket: re-key ledger names a move onto a key held by another account",
		email,
		otherEmail,
	);
});

it("a null record at the entry's target key declines the convergence instead of throwing", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "nulltarget@example.test";
	const oldUid = uid(email, "https://old.nulltarget.test");
	const newUid = uid(email, "https://new.nulltarget.test");
	seed(
		// The corrupt-store shape the read-time fold skips without removing (F1): a null is
		// not a record, so it is not "another account" either — the gate declines like the
		// fold's own twin for this evidence state.
		{[newUid]: null},
		{
			[oldUid]: {
				to: newUid,
				serverurls: urls("new.nulltarget.test"),
				id: "same-id",
				token: null,
				at: 1,
			},
		},
	);
	const stale = new Specialuser({
		serverurls: urls("old.nulltarget.test"),
		email,
		token: "stale-token",
		id: "same-id",
	});

	let saved: boolean | undefined;
	expect(() => (saved = stale.tryUpdateLocal())).not.toThrow();
	expect(saved).toBe(true);

	// The decline: the hostile pair warns and nothing converges...
	expect(warn).toHaveBeenCalledWith(
		"machloket: re-key ledger names a move onto a key that holds no record; not converging",
		oldUid,
		newUid,
	);
	expect(storedUsers()[newUid]).toBeNull();
	// ...and the save stayed pointer-only at the old key.
	expect(storedUsers()[oldUid].token).toBe("stale-token");
});

it("a null record at the account's own key falls to the plain write instead of throwing", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "nullown@example.test";
	const ownUid = uid(email, "https://own.null.test");
	// No ledger entry, own key holds the corrupt-store null (F1): the present-key branch
	// is not a usable record — the save re-adds over it.
	seed({[ownUid]: null});
	const user = new Specialuser({
		serverurls: urls("own.null.test"),
		email,
		token: "fresh-token",
		id: "same-id",
	});

	let saved: boolean | undefined;
	expect(() => (saved = user.tryUpdateLocal())).not.toThrow();
	expect(saved).toBe(true);

	expect(storedUsers()[ownUid].token).toBe("fresh-token");
	expect(warn).not.toHaveBeenCalled();
});

it("a null record at another key is skipped by the ambiguity scan instead of throwing", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "scan@example.test";
	const otherUid = uid("other@example.test", "https://other.null.test");
	// Own key absent, no ledger entry, an unrelated key holds the corrupt-store null: the
	// D5 scan classifies evidence states, and a null record is not one.
	seed({[otherUid]: null});
	const user = new Specialuser({
		serverurls: urls("own.scan.test"),
		email,
		token: "fresh-token",
		id: "same-id",
	});

	let saved: boolean | undefined;
	expect(() => (saved = user.tryUpdateLocal())).not.toThrow();
	expect(saved).toBe(true);

	// The plain re-add at the live key stands; the corrupt key is not read into, and no
	// credential warn fires for it.
	expect(storedUsers()[user.uid].token).toBe("fresh-token");
	expect(storedUsers()[otherUid]).toBeNull();
	expect(warn).not.toHaveBeenCalled();
});

it("adoption records the entry; an identical re-adoption leaves it byte-equal", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const email = "adopt@example.test";
	const user = new Specialuser({
		serverurls: urls("old.adopt.test"),
		email,
		token: "tok",
		id: "post-ready",
	});
	const oldUid = user.uid;
	seed({[oldUid]: {serverurls: urls("old.adopt.test"), email, token: "tok", id: "post-ready"}});

	expect(user.adoptMovedInstanceUrls({...urls("new.adopt.test")})).toBe(true);

	const entry = storedRekeys()[oldUid];
	expect(entry).toMatchObject({
		to: uid(email, "https://new.adopt.test"),
		id: "post-ready",
		token: null,
	});
	expect(entry.serverurls).toEqual(urls("new.adopt.test"));
	const first = JSON.stringify(storedRekeys());

	// Re-adoption (identity already moved): an ordinary save, the entry untouched.
	expect(user.adoptMovedInstanceUrls({...urls("new.adopt.test")})).toBe(true);
	expect(JSON.stringify(storedRekeys())).toBe(first);
});

it("an ordinary save by another instance leaves the ledger intact (writer preservation)", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const keeper = new Specialuser({
		serverurls: urls("a.preserve.test"),
		email: "a@preserve.test",
		token: "ta",
	});
	const other = new Specialuser({
		serverurls: urls("b.preserve.test"),
		email: "b@preserve.test",
		token: "tb",
	});
	const movedTo = uid("a@preserve.test", "https://c.preserve.test");
	seed(
		{
			[keeper.uid]: {serverurls: urls("a.preserve.test"), email: "a@preserve.test", token: "ta"},
			[other.uid]: {serverurls: urls("b.preserve.test"), email: "b@preserve.test", token: "tb"},
		},
		{
			[keeper.uid]: {
				to: movedTo,
				serverurls: urls("c.preserve.test"),
				token: null,
				at: 9,
			},
		},
	);

	expect(other.tryUpdateLocal()).toBe(true);

	expect(storedRekeys()[keeper.uid]).toMatchObject({to: movedTo, at: 9});
	expect(storedRekeys()[keeper.uid].serverurls).toEqual(urls("c.preserve.test"));
});

it("remove() prunes entries naming the removed uid, from or to; unrelated ones survive", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const user = new Specialuser({
		serverurls: urls("from.prune.test"),
		email: "from@prune.test",
		token: "t1",
	});
	const asTo = "as-to@prune.testhttps://y.prune.test";
	const unrelated = "unrelated@prune.testhttps://z.prune.test";
	const unrelatedTo = "w@prune.testhttps://w.prune.test";
	seed(
		{
			[user.uid]: {serverurls: urls("from.prune.test"), email: "from@prune.test", token: "t1"},
			[asTo]: {serverurls: urls("y.prune.test"), email: "as-to@prune.test", token: "t2"},
		},
		{
			[user.uid]: {
				to: "x@prune.testhttps://x.prune.test",
				serverurls: urls("x.prune.test"),
				token: null,
				at: 1,
			},
			[asTo]: {to: user.uid, serverurls: urls("from.prune.test"), token: null, at: 2},
			[unrelated]: {to: unrelatedTo, serverurls: urls("w.prune.test"), token: null, at: 3},
		},
	);

	await user.remove();

	expect(storedRekeys()[user.uid]).toBeUndefined();
	expect(storedRekeys()[asTo]).toBeUndefined();
	expect(storedRekeys()[unrelated]).toMatchObject({to: unrelatedTo, at: 3});
});

it("an entry whose urls derive the saving instance's own key warns and takes today's path (no recursion)", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "recursion@example.test";
	const user = new Specialuser({
		serverurls: urls("old.recursion.test"),
		email,
		token: "tok",
		id: "same-id",
	});
	seed(
		{},
		{
			[user.uid]: {
				// Names a different target but carries the instance's OWN urls: normalising
				// them derives the saving key itself, so a naive adoption hits its same-uid
				// early path and re-enters the guard on the same entry forever.
				to: uid(email, "https://elsewhere.test"),
				serverurls: urls("old.recursion.test"),
				id: "same-id",
				token: null,
				at: 1,
			},
		},
	);

	// Pre-fix this is a stack-overflow RangeError out of every setter — the throw IS the defect.
	expect(() => user.tryUpdateLocal()).not.toThrow();

	// Today's behavior: the record re-added at its own key, nothing written elsewhere.
	expect(Object.keys(storedUsers())).toEqual([user.uid]);
	expect(storedUsers()[user.uid].token).toBe("tok");
	expect(warn).toHaveBeenCalledTimes(1);
});

it("a pre-READY stale tab converges through the entry's token fallback", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "preready@example.test";
	const oldUid = uid(email, "https://old.preready.test");
	const newUid = uid(email, "https://new.preready.test");
	seed(
		{
			[newUid]: {
				serverurls: urls("new.preready.test"),
				email,
				token: "mover-token",
				loggedin: true,
			},
		},
		{
			[oldUid]: {
				to: newUid,
				serverurls: urls("new.preready.test"),
				token: "pre-ready-token",
				at: 1,
			},
		},
	);
	const stale = new Specialuser({
		serverurls: urls("old.preready.test"),
		email,
		token: "pre-ready-token",
	});

	expect(stale.tryUpdateLocal()).toBe(true);

	expect(storedUsers()[oldUid]).toBeUndefined();
	expect(storedUsers()[newUid].token).toBe("pre-ready-token");
	expect(storedRekeys()[oldUid]).toMatchObject({to: newUid, token: "pre-ready-token", at: 1});
});

it("an entry with an id never converges a pre-READY instance with none (incomparable anchors)", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "incomp@example.test";
	const oldUid = uid(email, "https://old.incomp.test");
	const newUid = uid(email, "https://new.incomp.test");
	seed(
		{
			// No id and a different token: no anchor match anywhere, so no ambiguity warn.
			[newUid]: {
				serverurls: urls("new.incomp.test"),
				email,
				token: "mover-token",
				loggedin: true,
			},
		},
		{
			[oldUid]: {
				to: newUid,
				serverurls: urls("new.incomp.test"),
				id: "entry-id",
				token: null,
				at: 1,
			},
		},
	);
	const stale = new Specialuser({
		serverurls: urls("old.incomp.test"),
		email,
		token: "stale-token",
	});

	expect(stale.tryUpdateLocal()).toBe(true);

	// Incomparable anchors: no convergence, silent (no warn), today's re-add.
	expect(storedUsers()[oldUid].token).toBe("stale-token");
	expect(storedUsers()[newUid].token).toBe("mover-token");
	expect(warn).not.toHaveBeenCalled();
});

it("an entry whose anchor mismatches falls to the ambiguity scan", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "mismatch@example.test";
	const oldUid = uid(email, "https://old.mismatch.test");
	const newUid = uid(email, "https://new.mismatch.test");
	seed(
		{
			// The instance's anchor, but at another key and with no ledger entry naming a
			// move THIS instance matches: ambiguous evidence, warned, not folded.
			[newUid]: {
				serverurls: urls("new.mismatch.test"),
				email,
				token: "mover-token",
				id: "mine",
				loggedin: true,
			},
		},
		{
			[oldUid]: {
				to: newUid,
				serverurls: urls("new.mismatch.test"),
				id: "entry-id",
				token: null,
				at: 1,
			},
		},
	);
	const stale = new Specialuser({
		serverurls: urls("old.mismatch.test"),
		email,
		token: "stale-token",
		id: "mine",
	});

	expect(stale.tryUpdateLocal()).toBe(true);

	expect(storedUsers()[newUid].token).toBe("mover-token");
	expect(storedUsers()[oldUid].token).toBe("stale-token");
	expect(warn).toHaveBeenCalledTimes(1);
});

it("an id-less (pre-READY) adoption records the entry with its token", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const email = "adopt2@example.test";
	const user = new Specialuser({
		serverurls: urls("old.adopt2.test"),
		email,
		token: "pre-token",
	});
	const oldUid = user.uid;
	seed({[oldUid]: {serverurls: urls("old.adopt2.test"), email, token: "pre-token"}});

	expect(user.adoptMovedInstanceUrls({...urls("new.adopt2.test")})).toBe(true);

	expect(storedRekeys()[oldUid]).toMatchObject({
		to: uid(email, "https://new.adopt2.test"),
		token: "pre-token",
	});
	expect("id" in storedRekeys()[oldUid]).toBe(false);
});

it("a dead payload never converges: the mover's record is not overwritten with poison", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "poison@example.test";
	const oldUid = uid(email, "https://old.poison.test");
	const newUid = uid(email, "https://new.poison.test");
	seed(
		{
			[newUid]: {
				serverurls: urls("new.poison.test"),
				email,
				token: "mover-token",
				id: "same-id",
				loggedin: true,
			},
		},
		{
			[oldUid]: {
				to: newUid,
				serverurls: urls("new.poison.test"),
				id: "same-id",
				token: null,
				at: 1,
			},
		},
	);
	// The 401 path's flipped instance: dead token, logged out — poison as a payload.
	const dead = new Specialuser({
		serverurls: urls("old.poison.test"),
		email,
		token: "dead-token",
		id: "same-id",
		loggedin: false,
	});

	expect(dead.tryUpdateLocal()).toBe(true);

	// No convergence: the mover's healthy record is untouched...
	expect(storedUsers()[newUid].token).toBe("mover-token");
	expect(storedUsers()[newUid].loggedin).toBe(true);
	// ...and today's behavior stands: the dead payload re-added at the old key.
	expect(storedUsers()[oldUid].loggedin).toBe(false);
	expect(storedUsers()[oldUid].token).toBe("dead-token");
});

it("invalidateAccount's dead payload lands at the old key, never over the mover's record", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "invalidate@example.test";
	const oldUid = uid(email, "https://old.invalidate.test");
	const newUid = uid(email, "https://new.invalidate.test");
	seed(
		{
			[newUid]: {
				serverurls: urls("new.invalidate.test"),
				email,
				token: "mover-token",
				id: "same-id",
				loggedin: true,
			},
			[oldUid]: {
				serverurls: urls("old.invalidate.test"),
				email,
				token: "dead-token",
				id: "same-id",
				loggedin: true,
			},
		},
		{
			[oldUid]: {
				to: newUid,
				serverurls: urls("new.invalidate.test"),
				id: "same-id",
				token: null,
				at: 1,
			},
		},
	);
	const live = new Specialuser({
		serverurls: urls("old.invalidate.test"),
		email,
		token: "dead-token",
		id: "same-id",
	});

	expect(invalidateAccount({uid: oldUid, token: "dead-token"})).toBe(true);

	// The flip landed at the OLD key, and the mover's healthy record is untouched (no E5
	// rollback: nothing threw).
	expect(storedUsers()[oldUid].loggedin).toBe(false);
	expect(storedUsers()[newUid].token).toBe("mover-token");
	expect(storedUsers()[newUid].loggedin).toBe(true);

	// The flipped instance's NEXT save (any setter's tryUpdateLocal) must not carry the
	// poison onto the mover's key either (the absent/present-key guard is gated too).
	live.json.token = "still-dead";
	expect(live.tryUpdateLocal()).toBe(true);
	expect(storedUsers()[newUid].token).toBe("mover-token");
	expect(Object.keys(storedUsers()).sort()).toEqual([newUid, oldUid].sort());
});

it("a cookie-mode payload never converges across api hosts (the cookie is host-bound)", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "hostbound@example.test";
	const oldUid = uid(email, "https://old.hostbound.test");
	const newUid = uid(email, "https://new.hostbound.test");
	seed(
		{
			[newUid]: {
				serverurls: urls("new.hostbound.test"),
				email,
				token: "mover-token",
				id: "same-id",
				loggedin: true,
			},
		},
		{
			[oldUid]: {
				to: newUid,
				serverurls: urls("new.hostbound.test"),
				id: "same-id",
				token: null,
				at: 1,
			},
		},
	);
	// A cookie-mode account whose cookie lives at its own api host (old.hostbound.test): the
	// entry names a move onto an instance on ANOTHER api host (new.hostbound.test) whose
	// server never set that cookie.
	const cookie = new Specialuser({
		serverurls: urls("old.hostbound.test"),
		email,
		auth_mode: "cookie",
		id: "same-id",
	});

	expect(cookie.tryUpdateLocal()).toBe(true);

	// No convergence: the mover's record is untouched...
	expect(storedUsers()[newUid].token).toBe("mover-token");
	expect(storedUsers()[newUid].loggedin).toBe(true);
	// ...and the cookie payload re-adds at its own key, silently.
	expect(storedUsers()[oldUid].auth_mode).toBe("cookie");
	expect(warn).not.toHaveBeenCalled();
});

it("a same-host converging save carries the payload's authCookie flag across", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "flag@example.test";
	const oldUid = uid(email, "https://old.flag.test");
	const newUid = uid(email, "https://new.flag.test");
	// A wellknown-only move: both api URLs sit on the same host, so the flag's subject — the
	// host's cookie offering — did not change with the move.
	const oldUrls = {
		api: "https://api.flag.test/v9",
		cdn: "https://cdn.flag.test",
		gateway: "wss://api.flag.test",
		wellknown: "https://old.flag.test",
		authCookie: true,
	};
	const newUrls = {
		api: "https://api.flag.test/v9",
		cdn: "https://cdn2.flag.test",
		gateway: "wss://api.flag.test",
		wellknown: "https://new.flag.test",
	};
	seed(
		{
			[newUid]: {
				serverurls: {...newUrls},
				email,
				token: "mover-token",
				id: "same-id",
				loggedin: true,
			},
		},
		{
			[oldUid]: {
				to: newUid,
				serverurls: {...newUrls},
				id: "same-id",
				token: null,
				at: 1,
			},
		},
	);
	const stale = new Specialuser({
		serverurls: {...oldUrls},
		email,
		token: "stale-token",
		id: "same-id",
	});

	expect(stale.tryUpdateLocal()).toBe(true);

	expect(storedUsers()[oldUid]).toBeUndefined();
	expect(storedUsers()[newUid].token).toBe("stale-token");
	// The landed record keeps the flag: a same-host move does not forget the host offers
	// cookie sessions (otherwise the account looks pre-discovery on its next start).
	expect(storedUsers()[newUid].serverurls.authCookie).toBe(true);
});

it("the stored pass of invalidateAccount lands its flip at the old key, never over the mover", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "storedpass@example.test";
	const oldUid = uid(email, "https://old.storedpass.test");
	const newUid = uid(email, "https://new.storedpass.test");
	seed(
		{
			[newUid]: {
				serverurls: urls("new.storedpass.test"),
				email,
				token: "mover-token",
				id: "same-id",
				loggedin: true,
			},
			// No live instance at this key: only the stored record, as when the 401 came from
			// an account whose tab closed (or was never this tab's).
			[oldUid]: {
				serverurls: urls("old.storedpass.test"),
				email,
				token: "dead-token",
				id: "same-id",
				loggedin: true,
			},
		},
		{
			[oldUid]: {
				to: newUid,
				serverurls: urls("new.storedpass.test"),
				id: "same-id",
				token: null,
				at: 1,
			},
		},
	);

	// The stored pass: the flip runs through a fresh Specialuser whose save is the poison's.
	expect(invalidateAccount({uid: oldUid, token: "dead-token"})).toBe(true);

	// Both keys survive: the flip landed at the OLD key, not over the mover's record.
	expect(Object.keys(storedUsers()).sort()).toEqual([oldUid, newUid].sort());
	expect(storedUsers()[oldUid].loggedin).toBe(false);
	expect(storedUsers()[oldUid].token).toBe("dead-token");
	expect(storedUsers()[newUid].token).toBe("mover-token");
	expect(storedUsers()[newUid].loggedin).toBe(true);
});

it("invalidateAccount flips the live instance and leaves a corrupt or non-object userinfos store untouched (TASK-168)", () => {
	const email = "corrupt-inv@example.test";
	const u = new Specialuser({
		serverurls: urls("corrupt-inv.test"),
		email,
		token: "dead-token",
		id: "corrupt-id",
		loggedin: true,
	});
	localStorage.setItem("userinfos", "{corrupt");

	expect(invalidateAccount({uid: u.uid, token: "dead-token"})).toBe(true);
	expect(u.json.loggedin).toBe(false);
	expect(localStorage.getItem("userinfos")).toBe("{corrupt");

	// Parseable store whose users[uid] entry is a non-object: live instance still flips,
	// return value stays true, and the corrupt non-object slot is left untouched.
	const u2 = new Specialuser({
		serverurls: urls("nonobj-inv.test"),
		email: "nonobj-inv@example.test",
		token: "dead-token-2",
		id: "nonobj-id",
		loggedin: true,
	});
	seed({[u2.uid]: "junk"});

	expect(invalidateAccount({uid: u2.uid, token: "dead-token-2"})).toBe(true);
	expect(u2.json.loggedin).toBe(false);
	expect(storedUsers()[u2.uid]).toBe("junk");
});

it("a caller's fresh authCookie answer wins over the stored flag on a same-host move", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "fresh@example.test";
	const oldUrls = {
		api: "https://api.fresh.test/v9",
		cdn: "https://cdn.fresh.test",
		gateway: "wss://api.fresh.test",
		wellknown: "https://old.fresh.test",
		authCookie: true,
	};
	// Discovery's fresh answer: the same api host (a bad-domain recovery), the instance has
	// since turned cookie sessions OFF, and the urls carry that verdict.
	const freshUrls = {
		api: "https://api.fresh.test/v9",
		cdn: "https://cdn2.fresh.test",
		gateway: "wss://api.fresh.test",
		wellknown: "https://new.fresh.test",
		authCookie: false,
	};
	const user = new Specialuser({serverurls: {...oldUrls}, email, token: "tok"});
	seed({[user.uid]: {serverurls: {...oldUrls}, email, token: "tok"}});

	expect(user.adoptMovedInstanceUrls({...freshUrls})).toBe(true);

	// The landed record keeps the FRESH false — the stored true must not come back over it.
	expect(storedUsers()[uid(email, "https://new.fresh.test")].serverurls.authCookie).toBe(false);
});

it("an adoption onto a new api host marks that host for cookie-mode credentialed requests (r6)", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "hostmark@example.test";
	const user = new Specialuser({
		serverurls: urls("old.hostmark.test"),
		email,
		auth_mode: "cookie",
		id: "same-id",
	});
	// The pre-move read marks the old api host (a cookie account is stored there)...
	cookieModeHosts.clear();
	seed({
		[user.uid]: {
			serverurls: urls("old.hostmark.test"),
			email,
			auth_mode: "cookie",
			id: "same-id",
			loggedin: true,
		},
	});
	getBulkUsers();
	expect(cookieModeHosts.has("old.hostmark.test")).toBe(true);

	expect(user.adoptMovedInstanceUrls({...urls("new.hostmark.test")})).toBe(true);

	// The moved host is marked the moment the write lands: a cookie-mode account on a moved
	// host must not send unmarked requests to the new host until the next reload.
	expect(cookieModeHosts.has("new.hostmark.test")).toBe(true);
	// Add-only: the stale old-host entry REMAINS (it only withholds credentials from
	// unmarked requests).
	expect(cookieModeHosts.has("old.hostmark.test")).toBe(true);
});

it("adoption's duplicate-replace records the replaced cookie account's orphaned cookie (r1)", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "orphan@example.test";
	const user = new Specialuser({
		serverurls: urls("old.orphan.test"),
		email,
		token: "tok",
		id: "same-id",
	});
	// The incumbent at the adoption target: a cookie account on ANOTHER api host (its
	// instance's API moved), so the adoption replaces a record whose cookie lives on at
	// that host with no record naming it.
	const newUid = uid(email, "https://new.orphan.test");
	seed({
		[user.uid]: {
			serverurls: urls("old.orphan.test"),
			email,
			token: "tok",
			id: "same-id",
			loggedin: true,
		},
		[newUid]: {
			serverurls: {
				api: "https://api2.orphan.test/v9",
				cdn: "https://new.orphan.test/cdn",
				gateway: "wss://new.orphan.test/gateway",
				wellknown: "https://new.orphan.test",
			},
			email,
			auth_mode: "cookie",
			id: "same-id",
			loggedin: true,
		},
	});

	expect(user.adoptMovedInstanceUrls({...urls("new.orphan.test")})).toBe(true);

	// The replaced record's cookie is recorded for the next start to end, at its own API
	// base — in the same write that replaced it (D1's one-write invariant).
	const pending = JSON.parse(localStorage.getItem("userinfos")!).pendingLogouts ?? {};
	expect(pending["api2.orphan.test"]).toEqual({
		api: "https://api2.orphan.test/v9",
		attempts: 0,
		since: expect.any(Number),
	});
});

it("adoption onto an incumbent holding the same cookie slot records no pending logout (takeover)", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "takeover@example.test";
	const user = new Specialuser({
		serverurls: urls("old.takeover.test"),
		email,
		auth_mode: "cookie",
		id: "same-id",
	});
	// The incumbent is the same session's cookie account on the very host this cookie-mode
	// adoption lands on: its slot is taken over, not orphaned.
	const newUid = uid(email, "https://new.takeover.test");
	seed({
		[user.uid]: {
			serverurls: urls("old.takeover.test"),
			email,
			auth_mode: "cookie",
			id: "same-id",
			loggedin: true,
		},
		[newUid]: {
			serverurls: urls("new.takeover.test"),
			email,
			auth_mode: "cookie",
			id: "same-id",
			loggedin: true,
		},
	});

	expect(user.adoptMovedInstanceUrls({...urls("new.takeover.test")})).toBe(true);

	// No cookie was orphaned by the takeover, so nothing is recorded.
	expect(JSON.parse(localStorage.getItem("userinfos")!).pendingLogouts).toBeUndefined();
});

it("a token taker adopting onto its own account's cookie record at its new api host records nothing (self-race, 12-03)", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "selfexempt@example.test";
	const user = new Specialuser({
		serverurls: urls("old.selfexempt.test"),
		email,
		token: "tok",
		id: "same-id",
	});
	// The taker's moved api host IS the incumbent cookie record's host, and the incumbent is
	// provably this account's own record (same string id, same email): another tab migrated
	// this account's session into the cookie there. Recording it would turn the taker's own
	// 401 self-healing (cookieVerdictFor401) into "dead".
	const newUid = uid(email, "https://new.selfexempt.test");
	const sharedUrls = {
		api: "https://api.selfexempt.test/v9",
		cdn: "https://new.selfexempt.test/cdn",
		gateway: "wss://new.selfexempt.test/gateway",
		wellknown: "https://new.selfexempt.test",
	};
	seed({
		[user.uid]: {
			serverurls: urls("old.selfexempt.test"),
			email,
			token: "tok",
			id: "same-id",
			loggedin: true,
		},
		[newUid]: {
			serverurls: {...sharedUrls},
			email,
			auth_mode: "cookie",
			id: "same-id",
			loggedin: true,
		},
	});

	expect(user.adoptMovedInstanceUrls({...sharedUrls})).toBe(true);

	// The self-race exemption: no pending logout for the taker's own account's slot.
	expect(JSON.parse(localStorage.getItem("userinfos")!).pendingLogouts).toBeUndefined();
});

it("the adoption self-race exemption needs a proven email: two undefined emails still record", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	// The taker's own record omits its email like the incumbent does: undefined ===
	// undefined is not a proof (the exemption is fail-closed on unprovable fields) — the
	// replaced record's cookie must be recorded.
	const user = new Specialuser({
		serverurls: urls("old.selfexempt2.test"),
		token: "tok",
		id: "same-id2",
	});
	// A no-email account's key is `email + wellknown` with email undefined, so the
	// moved-to key adoption computes for this taker is exactly the string below — the
	// incumbent sits where a real store would hold it for an account that never learned
	// its email.
	const newUid = "undefined" + "https://new.selfexempt2.test";
	const sharedUrls = {
		api: "https://api.selfexempt2.test/v9",
		cdn: "https://new.selfexempt2.test/cdn",
		gateway: "wss://new.selfexempt2.test/gateway",
		wellknown: "https://new.selfexempt2.test",
	};
	seed({
		[user.uid]: {
			serverurls: urls("old.selfexempt2.test"),
			token: "tok",
			id: "same-id2",
			loggedin: true,
		},
		[newUid]: {
			serverurls: {...sharedUrls},
			auth_mode: "cookie",
			id: "same-id2",
			loggedin: true,
		},
	});

	expect(user.adoptMovedInstanceUrls({...sharedUrls})).toBe(true);

	expect(JSON.parse(localStorage.getItem("userinfos")!).pendingLogouts).toEqual({
		"api.selfexempt2.test": {
			api: "https://api.selfexempt2.test/v9",
			attempts: 0,
			since: expect.any(Number),
		},
	});
});

it("the adoption self-race exemption passes on two null emails: a null-null proof records nothing (12-04)", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	// The 12-04 relax of the 12-03 strict letter: both records AFFIRMATIVELY email-less
	// (null on BOTH sides) with the same string id are provably the same account — a
	// defensive shape: this client's producers write email only as a string (adduser), so
	// affirmative nulls reach the proof from foreign stores, where the proof is the string
	// id plus the hostname slot. Two undefineds are
	// still not a proof (the pin above).
	const user = new Specialuser({
		serverurls: urls("old.nullselfexempt.test"),
		email: null,
		token: "tok",
		id: "same-id-null",
	});
	// A null-email account's key is `email + wellknown` with the string coercion of null,
	// so the moved-to key adoption computes for this taker is exactly the string below.
	const newUid = "null" + "https://new.nullselfexempt.test";
	const sharedUrls = {
		api: "https://api.nullselfexempt.test/v9",
		cdn: "https://new.nullselfexempt.test/cdn",
		gateway: "wss://new.nullselfexempt.test/gateway",
		wellknown: "https://new.nullselfexempt.test",
	};
	seed({
		[user.uid]: {
			serverurls: urls("old.nullselfexempt.test"),
			email: null,
			token: "tok",
			id: "same-id-null",
			loggedin: true,
		},
		[newUid]: {
			serverurls: {...sharedUrls},
			email: null,
			auth_mode: "cookie",
			id: "same-id-null",
			loggedin: true,
		},
	});

	expect(user.adoptMovedInstanceUrls({...sharedUrls})).toBe(true);

	// The null-null proof: no pending logout for the taker's own account's slot.
	expect(JSON.parse(localStorage.getItem("userinfos")!).pendingLogouts).toBeUndefined();
});

it("the self-race exemption fails closed: a same-host incumbent with a different id still records", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "selfrace2@example.test";
	const user = new Specialuser({
		serverurls: urls("old.selfrace2.test"),
		email,
		token: "tok",
		id: "mine",
	});
	// Same host as the taker's moved api, same email — but a DIFFERENT id: not provably the
	// taker's own account, so the cookie is a stranger's and must be recorded.
	const newUid = uid(email, "https://new.selfrace2.test");
	const sharedUrls = {
		api: "https://api.selfrace2.test/v9",
		cdn: "https://new.selfrace2.test/cdn",
		gateway: "wss://new.selfrace2.test/gateway",
		wellknown: "https://new.selfrace2.test",
	};
	seed({
		[user.uid]: {
			serverurls: urls("old.selfrace2.test"),
			email,
			token: "tok",
			id: "mine",
			loggedin: true,
		},
		[newUid]: {
			serverurls: {...sharedUrls},
			email,
			auth_mode: "cookie",
			id: "another-id",
			loggedin: true,
		},
	});

	expect(user.adoptMovedInstanceUrls({...sharedUrls})).toBe(true);

	const pending = JSON.parse(localStorage.getItem("userinfos")!).pendingLogouts ?? {};
	expect(pending["api.selfrace2.test"]).toEqual({
		api: "https://api.selfrace2.test/v9",
		attempts: 0,
		since: expect.any(Number),
	});
});

it("a same-wellknown adoption onto a new api host marks that host (r6)", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "swmark@example.test";
	// The api/gateway moved behind an UNCHANGED wellknown (the recovery ladder's same-key
	// shape): no identity moves, but the record's api host does.
	const oldUrls = {
		api: "https://oldapi.swmark.test/v9",
		cdn: "https://cdn.swmark.test",
		gateway: "wss://oldapi.swmark.test/gateway",
		wellknown: "https://same.swmark.test",
	};
	const newUrls = {
		api: "https://newapi.swmark.test/v9",
		cdn: "https://cdn2.swmark.test",
		gateway: "wss://newapi.swmark.test/gateway",
		wellknown: "https://same.swmark.test",
	};
	const user = new Specialuser({
		serverurls: {...oldUrls},
		email,
		auth_mode: "cookie",
		id: "same-id",
	});
	cookieModeHosts.clear();
	seed({
		[user.uid]: {
			serverurls: {...oldUrls},
			email,
			auth_mode: "cookie",
			id: "same-id",
			loggedin: true,
		},
	});

	expect(user.adoptMovedInstanceUrls({...newUrls})).toBe(true);
	expect(user.uid).toBe(email + "https://same.swmark.test");

	// The landed same-key save moved the record's api host: the new host is marked without
	// a reload.
	expect(cookieModeHosts.has("newapi.swmark.test")).toBe(true);
});

it("a window-closing save through updateLocal's windowKey move marks the moved host (r6)", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "wkw@example.test";
	const inst = new Specialuser({
		serverurls: urls("old.wkw.test"),
		email,
		auth_mode: "cookie",
		id: "same-id",
	});
	const oldUid = inst.uid;
	seed({
		[oldUid]: {
			serverurls: urls("old.wkw.test"),
			email,
			auth_mode: "cookie",
			id: "same-id",
			loggedin: true,
		},
	});
	cookieModeHosts.clear();
	// A quota-refused adoption: writeAccounts kept the re-keyed map in the session overlay
	// and armed storeKeyUid, so a later landed save moves the record through updateLocal's
	// windowKey path.
	let refuse = false;
	const realSetItem = Storage.prototype.setItem;
	vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
		if (this === localStorage && key === "userinfos" && refuse) throw quota();
		return realSetItem.call(this, key, value);
	});
	refuse = true;
	expect(inst.adoptMovedInstanceUrls({...urls("new.wkw.test")})).toBe(false);
	expect(inst.storeKeyUid).toBe(oldUid);
	expect(cookieModeHosts.has("new.wkw.test")).toBe(false);

	refuse = false;
	expect(inst.tryUpdateLocal()).toBe(true);

	// The window-closing save landed the record at its moved api host: marked.
	expect(cookieModeHosts.has("new.wkw.test")).toBe(true);
});

it("a saveFieldsQuietly heal that closes a refused window marks the moved host (r6)", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "healmark@example.test";
	const inst = new Specialuser({
		serverurls: urls("old.healmark.test"),
		email,
		token: "tok",
		id: "same-id",
	});
	const oldUid = inst.uid;
	const newUid = uid(email, "https://new.healmark.test");
	seed({
		[oldUid]: {
			serverurls: urls("old.healmark.test"),
			email,
			token: "tok",
			id: "same-id",
			loggedin: true,
		},
	});
	cookieModeHosts.clear();
	// A no-overlay refused adoption (an unserialisable record) arms the window...
	inst.json.localuserStore = {guilds: {m: {note: 1n}}};
	expect(inst.adoptMovedInstanceUrls({...urls("new.healmark.test")})).toBe(false);
	expect(inst.storeKeyUid).toBe(oldUid);
	// ...then another writer lands the re-key (the window closes underneath), with the
	// account's cookie-mode record at the moved api host.
	localStorage.setItem(
		"userinfos",
		JSON.stringify({
			currentuser: null,
			users: {
				[newUid]: {
					serverurls: urls("new.healmark.test"),
					email,
					auth_mode: "cookie",
					id: "same-id",
					loggedin: true,
				},
			},
		}),
	);

	// The full save still can't land (the record stays unserialisable for the whole-blob
	// write): the heal closes the window instead.
	expect(inst.tryUpdateLocal()).toBe(false);

	// The heal's converged record sits at the moved api host: marked.
	expect(cookieModeHosts.has("new.healmark.test")).toBe(true);
});

it("a plain save after a quota-refused same-wellknown adoption marks the moved host (r6)", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "plainmark@example.test";
	// The flag-3 fourth shape: a same-wellknown adoption (the early path) quota-refuses —
	// nothing lands, nothing fires — and a later plain save lands the moved api host.
	const oldUrls = {
		api: "https://oldapi.plainmark.test/v9",
		cdn: "https://cdn.plainmark.test",
		gateway: "wss://oldapi.plainmark.test/gateway",
		wellknown: "https://same.plainmark.test",
	};
	const newUrls = {
		api: "https://newapi.plainmark.test/v9",
		cdn: "https://cdn2.plainmark.test",
		gateway: "wss://newapi.plainmark.test/gateway",
		wellknown: "https://same.plainmark.test",
	};
	const user = new Specialuser({
		serverurls: {...oldUrls},
		email,
		auth_mode: "cookie",
		id: "same-id",
	});
	cookieModeHosts.clear();
	seed({
		[user.uid]: {
			serverurls: {...oldUrls},
			email,
			auth_mode: "cookie",
			id: "same-id",
			loggedin: true,
		},
	});
	let refuse = false;
	const realSetItem = Storage.prototype.setItem;
	vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
		if (this === localStorage && key === "userinfos" && refuse) throw quota();
		return realSetItem.call(this, key, value);
	});
	refuse = true;
	expect(user.adoptMovedInstanceUrls({...newUrls})).toBe(false);
	expect(cookieModeHosts.has("newapi.plainmark.test")).toBe(false);

	refuse = false;
	expect(user.tryUpdateLocal()).toBe(true);

	// The plain landed save wrote the record at its moved api host: marked without a reload.
	expect(cookieModeHosts.has("newapi.plainmark.test")).toBe(true);
});

it("an entry whose urls derive a third key warns and takes today's path (derivation mode b)", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "dmode@example.test";
	const oldUid = uid(email, "https://old.dmode.test");
	const newUid = uid(email, "https://new.dmode.test");
	seed(
		{
			[newUid]: {
				serverurls: urls("new.dmode.test"),
				email,
				token: "mover-token",
				id: "same-id",
				loggedin: true,
			},
		},
		{
			[oldUid]: {
				// Names newUid as the target but carries a THIRD host's urls: the write would
				// land at the derived third key, a key the same-email check never saw.
				to: newUid,
				serverurls: urls("third.dmode.test"),
				id: "same-id",
				token: null,
				at: 1,
			},
		},
	);
	const user = new Specialuser({
		serverurls: urls("old.dmode.test"),
		email,
		token: "tok",
		id: "same-id",
	});

	expect(user.tryUpdateLocal()).toBe(true);

	// The mover's record at the named target is untouched, and today's write stands at the
	// saving instance's own key — nothing landed at a derived third key.
	expect(Object.keys(storedUsers()).sort()).toEqual([newUid, oldUid].sort());
	expect(storedUsers()[newUid].token).toBe("mover-token");
	expect(storedUsers()[oldUid].token).toBe("tok");
	expect(warn).toHaveBeenCalledTimes(1);
});
