import {afterEach, expect, it, vi} from "vitest";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first). channel.js is stubbed so its drafts hook
// (channel.ts's `onIdentityMoved` registration) never registers: the M3 pin below proves the
// sweep moves drafts through its direct call, the way it must on the snapshot-only pages
// (invite/template/oauth2/embed) that never load channel.js at all.
vi.mock("../channel.js", () => ({Channel: class Channel {}}));
await import("../localuser");
const {
	getBulkUsers,
	Specialuser,
	onIdentityMoved,
	rekeyUsersSnapshot,
	resetFoldWarnsForTests,
	isStoredRecord,
} = await import("./utils.js");
const {insertRekey, rekeyAnchorFieldsMatch} = await import("./rekeyLedger.js");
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

const uid = (email: string, host: string) => email + "https://" + host;

/** A stored record for the shared test account, keyed at its (old) host. */
function record(host: string, over: Record<string, unknown> = {}) {
	return {
		serverurls: urls(host),
		email: "sweep@example.test",
		token: "t-" + host,
		id: "acct-1",
		username: "Sweep",
		loggedin: true,
		localuserStore: {token: "store-" + host},
		...over,
	};
}

/** The ledger entry a mover left behind: the record at `from` now lives at `to`. */
function ledgerEntry(toHost: string, over: Record<string, unknown> = {}) {
	return {
		to: uid("sweep@example.test", toHost),
		serverurls: urls(toHost),
		id: "acct-1",
		token: null,
		at: Date.now(),
		...over,
	};
}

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
	localStorage.removeItem("channelDraftsV1");
	sessionStorage.removeItem("currentuser");
	// A refused write leaves the refused blob in the session overlay and readItem prefers it:
	// without this, the next test's reads would see a leftover map, not its seed.
	resetSettingOverlayForTests();
	// The sweep's warns dedupe once per page; without this, one test's warn would silence
	// the next test's identical one.
	resetFoldWarnsForTests();
});

it("a reload folds the stale key into the moved-to key instead of carrying the duplicate", () => {
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const oldUid = uid("sweep@example.test", "old.sweep.test");
	const newUid = uid("sweep@example.test", "new.sweep.test");
	const mover = record("new.sweep.test", {token: "mover-token"});
	localStorage.setItem(
		"userinfos",
		JSON.stringify({
			currentuser: oldUid,
			users: {[oldUid]: record("old.sweep.test"), [newUid]: mover},
			rekeys: {[oldUid]: ledgerEntry("new.sweep.test")},
		}),
	);
	sessionStorage.setItem("currentuser", oldUid);
	localStorage.setItem("channelDraftsV1", JSON.stringify({[oldUid + ":123"]: "draft text"}));

	const json = getBulkUsers();

	// The duplicate is healed: one record, at the moved-to key — the incumbent (the mover's
	// own landed record) kept, the stale arrival dropped.
	expect(Object.keys(json.users)).toEqual([newUid]);
	expect(json.users[newUid].token).toBe("mover-token");
	expect(storedUsers()[newUid].token).toBe("mover-token");
	// The kept-incumbent arrival still moves everything that follows the identity: the
	// pointers and the drafts follow even though no record content changed hands.
	expect(json.currentuser).toBe(newUid);
	expect(JSON.parse(localStorage.getItem("userinfos")!).currentuser).toBe(newUid);
	expect(sessionStorage.getItem("currentuser")).toBe(newUid);
	expect(JSON.parse(localStorage.getItem("channelDraftsV1")!)).toEqual({
		[newUid + ":123"]: "draft text",
	});
	// Same session (the anchors agree): the drop mirrors adoption's silent own-record rule.
	expect(warn).not.toHaveBeenCalled();
});

it("a fold rewrites identity fields from the entry and the folded record reconstructs to its own key", () => {
	const oldUid = uid("sweep@example.test", "old.sweep.test");
	const newUid = uid("sweep@example.test", "new.sweep.test");
	const stale = record("old.sweep.test");
	seed({[oldUid]: stale}, {[oldUid]: ledgerEntry("new.sweep.test")});

	const json = getBulkUsers();

	expect(Object.keys(json.users)).toEqual([newUid]);
	const folded = json.users[newUid];
	// Identity rewritten from the entry's serverurls, so contents-based reads re-key it
	// FORWARD only: the record reconstructs to the key it now sits at.
	expect(folded.serverurls).toEqual(urls("new.sweep.test"));
	// Reconstructed from the RAW stored record, not the loadout's instance.
	expect(new Specialuser(storedUsers()[newUid]).uid).toBe(newUid);
	// Payload untouched: token, store and profile fields ride along as they were.
	expect(folded.token).toBe("t-old.sweep.test");
	expect(folded.localuserStore).toEqual({token: "store-old.sweep.test"});
	expect(folded.username).toBe("Sweep");
	expect(folded.id).toBe("acct-1");
	// The write landed through the standard writer.
	expect(storedUsers()[newUid].serverurls.wellknown).toBe("https://new.sweep.test");
});

it("a fold moves currentuser and the tab's session pick when they name the old key", () => {
	const oldUid = uid("sweep@example.test", "old.sweep.test");
	const newUid = uid("sweep@example.test", "new.sweep.test");
	localStorage.setItem(
		"userinfos",
		JSON.stringify({
			currentuser: oldUid,
			users: {[oldUid]: record("old.sweep.test")},
			rekeys: {[oldUid]: ledgerEntry("new.sweep.test")},
		}),
	);
	sessionStorage.setItem("currentuser", oldUid);

	const json = getBulkUsers();

	expect(json.currentuser).toBe(newUid);
	expect(JSON.parse(localStorage.getItem("userinfos")!).currentuser).toBe(newUid);
	expect(sessionStorage.getItem("currentuser")).toBe(newUid);
});

it("the fold moves channel drafts with no drafts hook registered (the direct call, M3)", () => {
	const oldUid = uid("sweep@example.test", "old.sweep.test");
	const newUid = uid("sweep@example.test", "new.sweep.test");
	seed({[oldUid]: record("old.sweep.test")}, {[oldUid]: ledgerEntry("new.sweep.test")});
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

	getBulkUsers();

	expect(JSON.parse(localStorage.getItem("channelDraftsV1")!)).toEqual({
		[newUid + ":123"]: "draft text",
		[oldUid + ":8443:123"]: "sibling",
		"other:1": "keep",
	});
});

it("the kept-incumbent fold keeps the to-key's draft over the stale arrival's on a collision", () => {
	const oldUid = uid("sweep@example.test", "old.sweep.test");
	const newUid = uid("sweep@example.test", "new.sweep.test");
	const mover = record("new.sweep.test", {token: "mover-token"});
	localStorage.setItem(
		"userinfos",
		JSON.stringify({
			currentuser: oldUid,
			users: {[oldUid]: record("old.sweep.test"), [newUid]: mover},
			rekeys: {[oldUid]: ledgerEntry("new.sweep.test")},
		}),
	);
	sessionStorage.setItem("currentuser", oldUid);
	localStorage.setItem(
		"channelDraftsV1",
		JSON.stringify({
			[newUid + ":123"]: "live draft",
			[oldUid + ":123"]: "stale draft",
		}),
	);

	const json = getBulkUsers();

	// The record rule keeps the incumbent; the draft rule follows it: the to-key's draft
	// survives, and the dropped arrival's draft is not left parked at the dying from-key.
	expect(Object.keys(json.users)).toEqual([newUid]);
	expect(json.users[newUid].token).toBe("mover-token");
	expect(JSON.parse(localStorage.getItem("channelDraftsV1")!)).toEqual({
		[newUid + ":123"]: "live draft",
	});
});

it("the kept-incumbent fold still moves a draft whose channel the to-key has none of", () => {
	const oldUid = uid("sweep@example.test", "old.sweep.test");
	const newUid = uid("sweep@example.test", "new.sweep.test");
	const mover = record("new.sweep.test", {token: "mover-token"});
	localStorage.setItem(
		"userinfos",
		JSON.stringify({
			currentuser: oldUid,
			users: {[oldUid]: record("old.sweep.test"), [newUid]: mover},
			rekeys: {[oldUid]: ledgerEntry("new.sweep.test")},
		}),
	);
	sessionStorage.setItem("currentuser", oldUid);
	localStorage.setItem(
		"channelDraftsV1",
		JSON.stringify({
			// The to-key drafts a different channel; channel 456 exists only at the from-key.
			[newUid + ":123"]: "live draft",
			[oldUid + ":456"]: "from-key only",
		}),
	);

	const json = getBulkUsers();

	// No collision, no rule to follow: the orphaned draft lands at the moved-to key.
	expect(Object.keys(json.users)).toEqual([newUid]);
	expect(JSON.parse(localStorage.getItem("channelDraftsV1")!)).toEqual({
		[newUid + ":123"]: "live draft",
		[newUid + ":456"]: "from-key only",
	});
});

it("the fold fires the remaining identity-move hooks and contains a hook's throw", () => {
	const oldUid = uid("sweep@example.test", "old.sweep.test");
	const newUid = uid("sweep@example.test", "new.sweep.test");
	seed({[oldUid]: record("old.sweep.test")}, {[oldUid]: ledgerEntry("new.sweep.test")});
	const observed: [string, string][] = [];
	const observer = (old: string, moved: string) => {
		observed.push([old, moved]);
	};
	const throwing = () => {
		throw new Error("hook boom");
	};
	// The thrower registers FIRST: a loop that stops at the first throw must fail this test,
	// not sail through because the thrower came last.
	const offThrowing = onIdentityMoved(throwing);
	const offObserver = onIdentityMoved(observer);
	const errors = vi.spyOn(console, "error").mockImplementation(() => {});

	try {
		getBulkUsers();
	} finally {
		offObserver();
		offThrowing();
	}

	// The move is reported to every follower, and one follower's throw doesn't stop the rest.
	expect(observed).toEqual([[oldUid, newUid]]);
	expect(errors).toHaveBeenCalledWith(
		"machloket: identity-move follower failed:",
		expect.any(Error),
	);
});

it("a fold arriving onto a key held by another account warns and folds nothing", () => {
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const oldUid = uid("sweep@example.test", "old.sweep.test");
	// Another account (a different email) sits at the entry's to-key — the cross-instance
	// id-collision shape. Never merged, never dropped, never overwritten.
	const otherEmail = "someone-else@example.test";
	const toUid = otherEmail + "https://new.sweep.test";
	seed(
		{
			[oldUid]: record("old.sweep.test"),
			[toUid]: record("new.sweep.test", {email: otherEmail}),
		},
		// The entry names the occupied key: the to-key is the other account's.
		{[oldUid]: {...ledgerEntry("new.sweep.test"), to: toUid}},
	);

	const setItem = vi.spyOn(Storage.prototype, "setItem");
	getBulkUsers();

	// Both records stay put; the ambiguous arrival is named instead of folded.
	expect(Object.keys(storedUsers()).sort()).toEqual([oldUid, toUid].sort());
	expect(storedUsers()[toUid].email).toBe(otherEmail);
	expect(storedUsers()[oldUid].id).toBe("acct-1");
	expect(warn).toHaveBeenCalledWith(
		"machloket: fold declined — the moved-to key holds a record that isn't the moved account",
		oldUid,
		toUid,
	);
	// A decline is a semantic no-op: no store write may ride on it.
	expect(setItem).not.toHaveBeenCalledWith("userinfos", expect.any(String));
	// The pair is linked by the entry itself (the entry survives; it names this very move):
	// the ledger-less-twin warn would be false here.
	expect(warn).not.toHaveBeenCalledWith(
		"machloket: two stored records share one credential anchor with no ledger entry; named, not folded",
		oldUid,
		toUid,
	);
});

it("an anchor-mismatched record at a from-key prunes the entry with a warn", () => {
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const oldUid = uid("sweep@example.test", "old.sweep.test");
	// A different server account now sits at the from-key: the record there is newer truth.
	seed(
		{[oldUid]: record("old.sweep.test", {id: "acct-2"})},
		{[oldUid]: ledgerEntry("new.sweep.test")},
	);

	getBulkUsers();

	expect(storedRekeys()[oldUid]).toBeUndefined();
	expect(Object.keys(storedUsers())).toEqual([oldUid]);
	expect(warn).toHaveBeenCalledWith(
		"machloket: fold pruned a re-key ledger entry whose from-key record no longer matches it",
		oldUid,
	);
});

it("an id-less entry is never pruned by an id-bearing record at the from-key", () => {
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const oldUid = uid("sweep@example.test", "old.sweep.test");
	const newUid = uid("sweep@example.test", "new.sweep.test");
	// The pre-READY entry recorded a token anchor only; the stale tab has since reached
	// READY (gained its id, token refreshed). D1: prune only on a POSITIVE id mismatch —
	// an id against no entry id is not that, and this entry is the only move history.
	seed(
		{[oldUid]: record("old.sweep.test", {token: "t-new"})},
		{[oldUid]: {to: newUid, serverurls: urls("new.sweep.test"), token: "t-old", at: Date.now()}},
	);

	getBulkUsers();

	expect(storedRekeys()[oldUid]).toBeDefined();
	expect(storedUsers()[oldUid].id).toBe("acct-1");
	expect(warn).not.toHaveBeenCalled();
});

it("a token-anchored (pre-READY) entry folds when the record's token matches it", () => {
	const oldUid = uid("sweep@example.test", "old.sweep.test");
	const newUid = uid("sweep@example.test", "new.sweep.test");
	seed(
		{[oldUid]: record("old.sweep.test", {id: undefined})},
		{
			[oldUid]: {
				to: newUid,
				serverurls: urls("new.sweep.test"),
				token: "t-old.sweep.test",
				at: Date.now(),
			},
		},
	);

	const json = getBulkUsers();

	// The token fallback is the anchor for an id-less entry: the fold proceeds with the
	// same identity rewrite, and the entry survives it (R3-1).
	expect(Object.keys(json.users)).toEqual([newUid]);
	expect(new Specialuser(storedUsers()[newUid]).uid).toBe(newUid);
	expect(storedRekeys()[oldUid]).toBeDefined();
});

it("two records sharing one credential anchor with no ledger entry warn but are not folded", () => {
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const aUid = uid("sweep@example.test", "a.sweep.test");
	const bUid = uid("sweep@example.test", "b.sweep.test");
	// The pre-ledger installed base: an ambiguous duplicate. Warn-only is the recorded
	// policy (D5) — which key wins is ambiguous without the move fact.
	seed({[aUid]: record("a.sweep.test"), [bUid]: record("b.sweep.test")});
	// Armed after the seed: the spy must see the read's writes, not the seed's.
	const setItem = vi.spyOn(Storage.prototype, "setItem");

	getBulkUsers();

	expect(Object.keys(storedUsers()).sort()).toEqual([aUid, bUid].sort());
	expect(storedRekeys()[aUid]).toBeUndefined();
	expect(warn).toHaveBeenCalledWith(
		"machloket: two stored records share one credential anchor with no ledger entry; named, not folded",
		aUid,
		bUid,
	);
	// Warn-only means write-only-nothing: a clean fixture produces zero writes.
	expect(setItem).not.toHaveBeenCalledWith("userinfos", expect.any(String));

	// Once per pair, not once per field — and once per page, not once per read: a second
	// fresh read of the same store adds no second warn.
	getBulkUsers();
	expect(warn).toHaveBeenCalledTimes(1);
});

it("two records sharing both id and token warn once, not per anchor field", () => {
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const aUid = uid("sweep@example.test", "a.sweep.test");
	const bUid = uid("sweep@example.test", "b.sweep.test");
	seed({
		[aUid]: record("a.sweep.test"),
		[bUid]: record("b.sweep.test", {token: "t-a.sweep.test"}),
	});

	getBulkUsers();

	expect(warn).toHaveBeenCalledTimes(1);
	expect(warn).toHaveBeenCalledWith(
		"machloket: two stored records share one credential anchor with no ledger entry; named, not folded",
		aUid,
		bUid,
	);
});

it("a fold that changes nothing writes nothing", () => {
	const oldUid = uid("sweep@example.test", "old.sweep.test");
	const newUid = uid("sweep@example.test", "new.sweep.test");
	// Post-fold state: the entry survives its fold (D1's lifecycle), the from-key is empty.
	seed({[newUid]: record("new.sweep.test")}, {[oldUid]: ledgerEntry("new.sweep.test")});
	const setItem = vi.spyOn(Storage.prototype, "setItem");

	getBulkUsers();

	expect(setItem).not.toHaveBeenCalledWith("userinfos", expect.any(String));
});

it("a fold write normalises the whole ledger map — raw invalid entries scrub at the first changing fold", () => {
	const oldUid = uid("sweep@example.test", "old.norm.test");
	const newUid = uid("sweep@example.test", "new.norm.test");
	// One valid entry the fold will act on, beside one raw invalid entry (at: "nope" —
	// unreadable to readRekeys, but persisted verbatim by today's write).
	seed(
		{[oldUid]: record("old.norm.test")},
		{
			[oldUid]: ledgerEntry("new.norm.test"),
			"junk@norm.test": {
				to: "x@norm.test",
				serverurls: urls("x.norm.test"),
				token: null,
				at: "nope",
			},
		},
	);

	getBulkUsers();

	// The persisted map is the readRekeys-filtered map on EVERY fold write: the hostile junk
	// is gone after the first fold that changes something, and the valid entry survives.
	expect(storedRekeys()["junk@norm.test"]).toBeUndefined();
	expect(storedRekeys()[oldUid]).toMatchObject({to: newUid});
});

it("a refused fold write is swallowed on a read path", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const oldUid = uid("sweep@example.test", "old.sweep.test");
	seed({[oldUid]: record("old.sweep.test")}, {[oldUid]: ledgerEntry("new.sweep.test")});
	const realSetItem = Storage.prototype.setItem;
	vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
		if (key === "userinfos") throw quota();
		return realSetItem.call(this, key, value);
	});

	// The snapshot-only pages (invite/template/oauth2/embed) are read paths: a convergence
	// write that hits quota must never fail the read.
	expect(() => getBulkUsers()).not.toThrow();
	// The refusal left the raw store as it was.
	expect(Object.keys(storedUsers())).toEqual([oldUid]);
});

it("a foreign save preserves the ledger and the landed fold", () => {
	const oldUid = uid("sweep@example.test", "old.sweep.test");
	const newUid = uid("sweep@example.test", "new.sweep.test");
	const otherUid = uid("other@example.test", "other.sweep.test");
	seed(
		{
			[oldUid]: record("old.sweep.test"),
			[otherUid]: record("other.sweep.test", {email: "other@example.test", id: "acct-2"}),
		},
		{[oldUid]: ledgerEntry("new.sweep.test")},
	);
	getBulkUsers();
	expect(Object.keys(storedUsers()).sort()).toEqual([newUid, otherUid].sort());

	// A writer that never heard of the ledger saves another account whole.
	const foreign = new Specialuser(storedUsers()[otherUid]);
	expect(foreign.tryUpdateLocal()).toBe(true);

	// The writer-preservation premise: serialiseForStore is plain JSON.stringify, so the
	// rekeys field survives every writer — the entry and the fold are both still there.
	expect(Object.keys(storedRekeys())).toEqual([oldUid]);
	expect(Object.keys(storedUsers()).sort()).toEqual([newUid, otherUid].sort());
});

it("an entry survives its fold — a still-live stale instance's next save converges through it", () => {
	const oldUid = uid("sweep@example.test", "old.sweep.test");
	const newUid = uid("sweep@example.test", "new.sweep.test");
	const staleJson = record("old.sweep.test");
	seed({[oldUid]: staleJson}, {[oldUid]: ledgerEntry("new.sweep.test")});

	// The stale instance was constructed before the fold: its uid is still the old key.
	const stale = new Specialuser(staleJson);
	expect(stale.uid).toBe(oldUid);

	getBulkUsers();
	expect(Object.keys(storedUsers())).toEqual([newUid]);
	// The fold never deletes the entry (R3-1): the fold and the handler are readers.
	expect(Object.keys(storedRekeys())).toEqual([oldUid]);

	// The stale instance's next save converges onto the moved key instead of re-adding it.
	expect(stale.tryUpdateLocal()).toBe(true);
	expect(Object.keys(storedUsers())).toEqual([newUid]);
	expect(storedUsers()[oldUid]).toBeUndefined();
	expect(stale.uid).toBe(newUid);
	expect(Object.keys(storedRekeys())).toEqual([oldUid]);
});

it("a flagged token record folds across api hosts with the flag dropped", () => {
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const oldUid = uid("sweep@example.test", "old.sweep.test");
	const newUid = uid("sweep@example.test", "new.sweep.test");
	// The authCookie flag marks that the host OFFERS cookies, not that this record HOLDS
	// one: a token account keeps the flag persistently (migrateToCookieSession can stay on
	// the token). auth_mode is the cookie holder — so this is a header account, and the
	// fold proceeds exactly as D2 converges the same shape at save time.
	const flagged = {
		...record("old.sweep.test"),
		serverurls: {...urls("old.sweep.test"), authCookie: true},
	};
	seed({[oldUid]: flagged}, {[oldUid]: ledgerEntry("new.sweep.test")});

	const json = getBulkUsers();

	expect(Object.keys(json.users)).toEqual([newUid]);
	// The rewrite drops the flag: it described the old host, and the new host's offering
	// is unknown until its own discovery answers.
	expect(json.users[newUid].serverurls).toEqual(urls("new.sweep.test"));
	expect(json.users[newUid].token).toBe("t-old.sweep.test");
	expect(storedUsers()[newUid].serverurls.wellknown).toBe("https://new.sweep.test");
	expect(warn).not.toHaveBeenCalled();
});

it("a cookie-mode record (auth_mode) does not fold across api hosts", () => {
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const oldUid = uid("sweep@example.test", "old.sweep.test");
	const newUid = uid("sweep@example.test", "new.sweep.test");
	// The cookie holder: auth_mode === "cookie" (set as adoptCookieSession deletes the
	// token). The cookie lives at the old api host; the fold would land a record claiming
	// a cookie the new host never set.
	const cookieRecord = record("old.sweep.test", {auth_mode: "cookie"});
	seed({[oldUid]: cookieRecord}, {[oldUid]: ledgerEntry("new.sweep.test")});
	// Armed after the seed: the spy must see the read's writes, not the seed's.
	const setItem = vi.spyOn(Storage.prototype, "setItem");

	getBulkUsers();

	expect(Object.keys(storedUsers())).toEqual([oldUid]);
	expect(storedUsers()[oldUid].serverurls.wellknown).toBe("https://old.sweep.test");
	expect(storedRekeys()[oldUid].to).toBe(newUid);
	expect(warn).toHaveBeenCalledWith(
		"machloket: fold declined — a cookie-mode record cannot fold to another api host",
		oldUid,
		newUid,
	);
	// A decline is a semantic no-op: no store write may ride on it.
	expect(setItem).not.toHaveBeenCalledWith("userinfos", expect.any(String));
});

it("a cookie-mode record crossing api hosts declines alike onto an occupied key", () => {
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const oldUid = uid("sweep@example.test", "old.sweep.test");
	const newUid = uid("sweep@example.test", "new.sweep.test");
	// The gate is hoisted above the arrival rules: with an incumbent at the to-key, an
	// unguarded kept-incumbent branch would silently DROP the record — the fold drops it,
	// the stale save re-adds it, per fresh read (the flip-flop D2 refuses to converge).
	const cookieRecord = record("old.sweep.test", {auth_mode: "cookie"});
	seed(
		{[oldUid]: cookieRecord, [newUid]: record("new.sweep.test")},
		{[oldUid]: ledgerEntry("new.sweep.test")},
	);
	// Armed after the seed: the spy must see the read's writes, not the seed's.
	const setItem = vi.spyOn(Storage.prototype, "setItem");

	getBulkUsers();

	expect(Object.keys(storedUsers()).sort()).toEqual([oldUid, newUid].sort());
	expect(storedUsers()[oldUid].auth_mode).toBe("cookie");
	expect(storedRekeys()[oldUid].to).toBe(newUid);
	expect(warn).toHaveBeenCalledWith(
		"machloket: fold declined — a cookie-mode record cannot fold to another api host",
		oldUid,
		newUid,
	);
	expect(setItem).not.toHaveBeenCalledWith("userinfos", expect.any(String));
});

it("two cookie-declined folds in one read warn twice — the dedupe keys on message and keys", () => {
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	// Two distinct accounts (no shared credential anchor, so no twin warn), each declined
	// by the cookie gate: the same message under two key pairs must not dedupe to one
	// warn — the dedupe key is message + keys, and this pin holds that arm open.
	const o1 = uid("first@example.test", "one.sweep.test");
	const n1 = uid("first@example.test", "moved-one.sweep.test");
	const o2 = uid("second@example.test", "two.sweep.test");
	const n2 = uid("second@example.test", "moved-two.sweep.test");
	const cookieRecord = (host: string, email: string, id: string) => ({
		serverurls: urls(host),
		email,
		id,
		loggedin: true,
		auth_mode: "cookie",
	});
	seed(
		{
			[o1]: cookieRecord("one.sweep.test", "first@example.test", "acct-1"),
			[o2]: cookieRecord("two.sweep.test", "second@example.test", "acct-2"),
		},
		{
			[o1]: {...ledgerEntry("moved-one.sweep.test"), to: n1, id: "acct-1"},
			[o2]: {...ledgerEntry("moved-two.sweep.test"), to: n2, id: "acct-2"},
		},
	);

	getBulkUsers();

	expect(warn).toHaveBeenCalledTimes(2);
	expect(warn).toHaveBeenCalledWith(
		"machloket: fold declined — a cookie-mode record cannot fold to another api host",
		o1,
		n1,
	);
	expect(warn).toHaveBeenCalledWith(
		"machloket: fold declined — a cookie-mode record cannot fold to another api host",
		o2,
		n2,
	);
});

it("a cookie-mode record with an unparseable api fails closed", () => {
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const oldUid = uid("sweep@example.test", "old.sweep.test");
	const newUid = uid("sweep@example.test", "new.sweep.test");
	// No parseable api, no provable host: the fold must not land a cookie claim on the
	// entry's host. The gate's comparison throws and its catch declines unconditionally —
	// only a cookie-mode record can reach the comparison, since a token record
	// short-circuits on auth_mode first.
	const cookieRecord = {
		...record("old.sweep.test"),
		auth_mode: "cookie",
		serverurls: {...urls("old.sweep.test"), api: "not a url"},
	};
	seed({[oldUid]: cookieRecord}, {[oldUid]: ledgerEntry("new.sweep.test")});
	// Armed after the seed: the spy must see the read's writes, not the seed's.
	const setItem = vi.spyOn(Storage.prototype, "setItem");

	getBulkUsers();

	expect(Object.keys(storedUsers())).toEqual([oldUid]);
	expect(storedUsers()[oldUid].auth_mode).toBe("cookie");
	expect(warn).toHaveBeenCalledWith(
		"machloket: fold declined — a cookie-mode record's api host is unprovable",
		oldUid,
		newUid,
	);
	expect(setItem).not.toHaveBeenCalledWith("userinfos", expect.any(String));
});

it("a token record with an unparseable api still folds (the fold repairs it)", () => {
	const oldUid = uid("sweep@example.test", "old.sweep.test");
	const newUid = uid("sweep@example.test", "new.sweep.test");
	// The gate never touches this shape: its condition short-circuits on auth_mode, so a
	// token record skips the slot comparison and its catch entirely — and a header record
	// with a broken api is exactly what the identity rewrite repairs.
	const broken = {
		...record("old.sweep.test"),
		serverurls: {...urls("old.sweep.test"), api: "not a url"},
	};
	seed({[oldUid]: broken}, {[oldUid]: ledgerEntry("new.sweep.test")});

	const json = getBulkUsers();

	expect(Object.keys(json.users)).toEqual([newUid]);
	expect(json.users[newUid].serverurls).toEqual(urls("new.sweep.test"));
	expect(new Specialuser(storedUsers()[newUid]).uid).toBe(newUid);
});

it("a null record at a from-key or an occupied to-key neither throws nor folds", () => {
	const oldUid = uid("sweep@example.test", "old.sweep.test");
	const newUid = uid("sweep@example.test", "new.sweep.test");
	// Store corruption the construction loop used to drop: the fold must tolerate it, not
	// throw out of getBulkUsers (which at boot fails the module load). Red-first: a `null`
	// here threw TypeError out of the sweep.
	localStorage.setItem(
		"userinfos",
		JSON.stringify({
			currentuser: null,
			users: {[oldUid]: null, [newUid]: record("new.sweep.test")},
			rekeys: {[oldUid]: ledgerEntry("new.sweep.test")},
		}),
	);
	// Armed after the seed: the spy must see the read's writes, not the seed's.
	const setItem = vi.spyOn(Storage.prototype, "setItem");
	expect(() => getBulkUsers()).not.toThrow();
	expect(storedUsers()[oldUid]).toBeNull();
	expect(storedUsers()[newUid].token).toBe("t-new.sweep.test");
	expect(setItem).not.toHaveBeenCalledWith("userinfos", expect.any(String));

	// The same shape on the arrival side: a null incumbent at the to-key takes the decline
	// branch and is never dereferenced.
	localStorage.setItem(
		"userinfos",
		JSON.stringify({
			currentuser: null,
			users: {[oldUid]: record("old.sweep.test"), [newUid]: null},
			rekeys: {[oldUid]: ledgerEntry("new.sweep.test")},
		}),
	);
	// Cleared after the seed: the spy must see the read's writes, not the seed's.
	setItem.mockClear();
	expect(() => getBulkUsers()).not.toThrow();
	expect(storedUsers()[oldUid].id).toBe("acct-1");
	expect(storedUsers()[newUid]).toBeNull();
	expect(setItem).not.toHaveBeenCalledWith("userinfos", expect.any(String));
});

it("a store-built last-hop-first chain (W→X→Y) converges one read per hop", () => {
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const wUid = uid("sweep@example.test", "w.sweep.test");
	const xUid = uid("sweep@example.test", "x.sweep.test");
	const yUid = uid("sweep@example.test", "y.sweep.test");
	// The same-anchor chain built directly in STORE state, keyed last-hop-first ([X, W]):
	// an anchor-agreeing insert deletes the onward entry at insert time (TASK-200,
	// 12-04), but the dev button's batch inserts opt out (batchKeys), so
	// same-account forward chains still form in store state — and survive one fold
	// read; pre-amendment stores and hostile writes hold them too. The fold must still
	// converge them: one read per hop (two reads, two writes here), silent throughout;
	// a first-hop-first iteration takes one read, pinned separately below.
	// (The old occupancy check (`entries[toUid] !== undefined`) declined the chain
	// forever, stranding the record at W under a false cycle warn.)
	const users = {[wUid]: record("w.sweep.test")};
	const entries = {
		[xUid]: ledgerEntry("y.sweep.test"),
		[wUid]: ledgerEntry("x.sweep.test"),
	};
	seed(users, entries);
	// Armed after the seed: the spy must see the read's writes, not the seed's.
	const setItem = vi.spyOn(Storage.prototype, "setItem");

	// One read per hop: the first read lands the record at X (X's entry iterates first,
	// holds no record, and is skipped), the second reads it at X and folds X→Y.
	expect(Object.keys(getBulkUsers().users)).toEqual([xUid]);
	expect(Object.keys(getBulkUsers().users)).toEqual([yUid]);
	expect(storedUsers()[yUid].serverurls).toEqual(urls("y.sweep.test"));
	expect(new Specialuser(storedUsers()[yUid]).uid).toBe(yUid);
	expect(warn).not.toHaveBeenCalled();
	expect(setItem.mock.calls.filter((c) => c[0] === "userinfos")).toHaveLength(2);
	// Converged: the follow-up reads are no-ops — no store write.
	setItem.mockClear();
	getBulkUsers();
	getBulkUsers();
	expect(setItem).not.toHaveBeenCalledWith("userinfos", expect.any(String));
});

it("a hand-seeded first-hop-first chain (W→X→Y) converges in one read", () => {
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const wUid = uid("sweep@example.test", "w.sweep.test");
	const xUid = uid("sweep@example.test", "x.sweep.test");
	const yUid = uid("sweep@example.test", "y.sweep.test");
	// The same chain, seeded first-hop-first (insertion order [W, X]): one read, each
	// hop's entry processing the record the previous hop just landed.
	seed(
		{[wUid]: record("w.sweep.test")},
		{
			[wUid]: ledgerEntry("x.sweep.test"),
			[xUid]: ledgerEntry("y.sweep.test"),
		},
	);
	// Armed after the seed: the spy must see the read's writes, not the seed's.
	const setItem = vi.spyOn(Storage.prototype, "setItem");

	const json = getBulkUsers();

	expect(Object.keys(json.users)).toEqual([yUid]);
	expect(json.users[yUid].serverurls).toEqual(urls("y.sweep.test"));
	expect(new Specialuser(storedUsers()[yUid]).uid).toBe(yUid);
	expect(warn).not.toHaveBeenCalled();
	// Converged: the follow-up reads are no-ops — no store write.
	setItem.mockClear();
	getBulkUsers();
	getBulkUsers();
	expect(setItem).not.toHaveBeenCalledWith("userinfos", expect.any(String));
});

it("a ledger naming a re-key cycle folds nothing and writes nothing", () => {
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const oldUid = uid("sweep@example.test", "old.sweep.test");
	const newUid = uid("sweep@example.test", "new.sweep.test");
	// A cycle (hostile, or a compression artefact — TASK-200: insertRekey itself can
	// return one): walking `to` from this entry revisits a key, so folding it would
	// move the record back and forth — a store write on every fresh read. (A forward
	// chain, by contrast, is legal — TASK-200 — and the chain pins follow it to the end.)
	seed(
		{[oldUid]: record("old.sweep.test")},
		{
			[oldUid]: ledgerEntry("new.sweep.test"),
			[newUid]: {
				to: oldUid,
				serverurls: urls("old.sweep.test"),
				id: "acct-1",
				token: null,
				at: Date.now(),
			},
		},
	);
	// Armed after the seed: the spy must see the read's writes, not the seed's.
	const setItem = vi.spyOn(Storage.prototype, "setItem");

	getBulkUsers();

	expect(Object.keys(storedUsers())).toEqual([oldUid]);
	expect(setItem).not.toHaveBeenCalledWith("userinfos", expect.any(String));
	expect(warn).toHaveBeenCalledWith(
		"machloket: fold declined — the ledger names a re-key cycle",
		oldUid,
		newUid,
	);
});

it("a ledger naming a three-key cycle folds nothing and writes nothing", () => {
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const aUid = uid("sweep@example.test", "cycle-a.sweep.test");
	const bUid = uid("sweep@example.test", "cycle-b.sweep.test");
	const cUid = uid("sweep@example.test", "cycle-c.sweep.test");
	// The two-cycle pin alone would let a walk reduced to "does the next hop point
	// straight back" survive: this cycle only revisits after two hops. The record sits
	// at one key of the cycle; the walk must reach back around to the from-key and
	// decline — zero writes over three reads.
	seed(
		{[aUid]: record("cycle-a.sweep.test")},
		{
			[aUid]: ledgerEntry("cycle-b.sweep.test"),
			[bUid]: ledgerEntry("cycle-c.sweep.test"),
			[cUid]: ledgerEntry("cycle-a.sweep.test"),
		},
	);
	// Armed after the seed: the spy must see the read's writes, not the seed's.
	const setItem = vi.spyOn(Storage.prototype, "setItem");

	getBulkUsers();
	getBulkUsers();
	getBulkUsers();

	expect(Object.keys(storedUsers())).toEqual([aUid]);
	expect(setItem).not.toHaveBeenCalledWith("userinfos", expect.any(String));
	expect(warn).toHaveBeenCalledWith(
		"machloket: fold declined — the ledger names a re-key cycle",
		aUid,
		bUid,
	);
});

it("a chain hop leading into a cycle declines and writes nothing", () => {
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const wUid = uid("sweep@example.test", "w.sweep.test");
	const aUid = uid("sweep@example.test", "cycle-a.sweep.test");
	const bUid = uid("sweep@example.test", "cycle-b.sweep.test");
	const cUid = uid("sweep@example.test", "cycle-c.sweep.test");
	// The tail hop itself is legal-shaped; only the walk reaching back around to a
	// visited key declines it. A one-hop check (next hop points straight back) would
	// fold W→A and then oscillate inside the cycle forever — a write per fresh read.
	seed(
		{[wUid]: record("w.sweep.test")},
		{
			[wUid]: ledgerEntry("cycle-a.sweep.test"),
			[aUid]: ledgerEntry("cycle-b.sweep.test"),
			[bUid]: ledgerEntry("cycle-c.sweep.test"),
			[cUid]: ledgerEntry("cycle-a.sweep.test"),
		},
	);
	// Armed after the seed: the spy must see the read's writes, not the seed's.
	const setItem = vi.spyOn(Storage.prototype, "setItem");

	getBulkUsers();
	getBulkUsers();

	expect(Object.keys(storedUsers())).toEqual([wUid]);
	expect(setItem).not.toHaveBeenCalledWith("userinfos", expect.any(String));
	expect(warn).toHaveBeenCalledWith(
		"machloket: fold declined — the ledger names a re-key cycle",
		wUid,
		aUid,
	);
});

it("hostile extras on the entry's serverurls never reach the stored record", () => {
	const oldUid = uid("sweep@example.test", "old.sweep.test");
	const newUid = uid("sweep@example.test", "new.sweep.test");
	// The rewrite builds the record's URLs from the entry's four URL fields only; an entry
	// is foreign data, and its extras must not land in the store.
	const hostile = {
		...ledgerEntry("new.sweep.test"),
		serverurls: {...urls("new.sweep.test"), authCookie: "yes", junk: {a: 1}},
	};
	seed({[oldUid]: record("old.sweep.test")}, {[oldUid]: hostile});

	const json = getBulkUsers();

	expect(Object.keys(json.users)).toEqual([newUid]);
	expect(json.users[newUid].serverurls).toEqual(urls("new.sweep.test"));
});

it("an entry whose to disagrees with its own wellknown is declined by the derived-key guard", () => {
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const oldUid = uid("sweep@example.test", "old.sweep.test");
	// entry.to names a key the entry's own URLs don't derive: folding would rewrite
	// identity to a key the record doesn't reconstruct to — the oscillation shape.
	const phantomUid = uid("sweep@example.test", "phantom.sweep.test");
	seed(
		{[oldUid]: record("old.sweep.test")},
		{[oldUid]: {...ledgerEntry("other.sweep.test"), to: phantomUid}},
	);
	const setItem = vi.spyOn(Storage.prototype, "setItem");

	getBulkUsers();

	expect(Object.keys(storedUsers())).toEqual([oldUid]);
	expect(warn).toHaveBeenCalledWith(
		"machloket: re-key ledger entry inconsistent with its own URLs; not folding",
		oldUid,
		phantomUid,
	);
	expect(setItem).not.toHaveBeenCalledWith("userinfos", expect.any(String));
});

it("the identity rewrite carries the record's authCookie flag into a vacuum (same api host)", () => {
	const oldUid = uid("sweep@example.test", "old.sweep.test");
	const newUid = uid("sweep@example.test", "new.sweep.test");
	// A wellknown-only move: the api host (and with it the cookie slot) stays.
	const carriedRecord = {
		...record("old.sweep.test"),
		serverurls: {...urls("old.sweep.test"), api: "https://shared.sweep.test/v9", authCookie: true},
	};
	const entry = {
		...ledgerEntry("new.sweep.test"),
		serverurls: {
			api: "https://shared.sweep.test/v9",
			cdn: "https://new.sweep.test/cdn",
			gateway: "wss://new.sweep.test/gateway",
			wellknown: "https://new.sweep.test",
		},
	};
	seed({[oldUid]: carriedRecord}, {[oldUid]: entry});

	const json = getBulkUsers();

	expect(Object.keys(json.users)).toEqual([newUid]);
	// The flag describes the host, and the host didn't change: it rides along.
	expect(json.users[newUid].serverurls.authCookie).toBe(true);
	expect(json.users[newUid].serverurls.wellknown).toBe("https://new.sweep.test");
});

it("the entry's own authCookie flag outranks the record's in the identity rewrite", () => {
	const oldUid = uid("sweep@example.test", "old.sweep.test");
	const newUid = uid("sweep@example.test", "new.sweep.test");
	// validEntry tolerates extra fields: a foreign or older store can carry a flag on the
	// entry, and that value is the fresher answer about the moved-to host.
	const carriedRecord = {
		...record("old.sweep.test"),
		serverurls: {...urls("old.sweep.test"), api: "https://shared.sweep.test/v9", authCookie: true},
	};
	const entry = {
		...ledgerEntry("new.sweep.test"),
		serverurls: {
			api: "https://shared.sweep.test/v9",
			cdn: "https://new.sweep.test/cdn",
			gateway: "wss://new.sweep.test/gateway",
			wellknown: "https://new.sweep.test",
			authCookie: false,
		},
	};
	seed({[oldUid]: carriedRecord}, {[oldUid]: entry});

	const json = getBulkUsers();

	expect(Object.keys(json.users)).toEqual([newUid]);
	expect(json.users[newUid].serverurls.authCookie).toBe(false);
});

it("the keep-existing arrival-drop records a dropped cookie arrival's orphaned cookie (D6)", () => {
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "sweep@example.test";
	// The arrival: a cookie account at api host a.drop-record.test. The incumbent: the same
	// session's record at another api host. The entry's api slot equals the arrival's own
	// (the cookie-host gate passes), so the keep-existing branch drops the arrival — whose
	// cookie then lives on at its host with no record naming it.
	const fromUid = uid(email, "old.drop-record.test");
	const toUid = uid(email, "new.drop-record.test");
	seed(
		{
			[fromUid]: {
				serverurls: urls("a.drop-record.test"),
				email,
				auth_mode: "cookie",
				id: "acct-1",
				loggedin: true,
			},
			[toUid]: record("new.drop-record.test"),
		},
		{
			[fromUid]: {
				to: toUid,
				serverurls: urls("a.drop-record.test"),
				id: "acct-1",
				token: null,
				at: Date.now(),
			},
		},
	);

	getBulkUsers();

	// The fold itself stands: the incumbent kept, the arrival dropped.
	expect(Object.keys(storedUsers())).toEqual([toUid]);
	// The dropped arrival's cookie is recorded for the next start to end, at its own API
	// base — riding the sweep's single write.
	const pending = JSON.parse(localStorage.getItem("userinfos")!).pendingLogouts ?? {};
	expect(pending["a.drop-record.test"]).toEqual({
		api: "https://a.drop-record.test/v9",
		attempts: 0,
		since: expect.any(Number),
	});
	expect(warn).not.toHaveBeenCalled();
});

it("a cookie arrival dropped onto an incumbent holding its cookie slot records nothing", () => {
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "sweep@example.test";
	// The takeover shape: the arrival and the incumbent are cookie accounts on the SAME api
	// host (a wellknown-only move), so the incumbent holds the slot and the dropped
	// arrival's cookie is not orphaned.
	const fromUid = uid(email, "old.drop-take.test");
	const toUid = uid(email, "new.drop-take.test");
	seed(
		{
			[fromUid]: {
				serverurls: urls("api.drop-take.test"),
				email,
				auth_mode: "cookie",
				id: "acct-1",
				loggedin: true,
			},
			[toUid]: {
				serverurls: urls("api.drop-take.test"),
				email,
				auth_mode: "cookie",
				id: "acct-1",
				loggedin: true,
			},
		},
		{
			[fromUid]: {
				to: toUid,
				serverurls: urls("api.drop-take.test"),
				id: "acct-1",
				token: null,
				at: Date.now(),
			},
		},
	);

	getBulkUsers();

	expect(Object.keys(storedUsers())).toEqual([toUid]);
	expect(JSON.parse(localStorage.getItem("userinfos")!).pendingLogouts).toBeUndefined();
	expect(warn).not.toHaveBeenCalled();
});

it("a cookie arrival dropped onto a same-host same-id token incumbent records nothing (self-race, 12-03)", () => {
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "sweep@example.test";
	// The arrival: this account's cookie record. The incumbent: the same account's token
	// record on the SAME api host (same string id, same email) — the migration's other side.
	// Recording the dropped arrival's cookie would orphan the account's own live session.
	const fromUid = uid(email, "old.drop-self.test");
	const toUid = uid(email, "new.drop-self.test");
	const sharedApi = {
		api: "https://api.drop-self.test/v9",
		cdn: "https://old.drop-self.test/cdn",
		gateway: "wss://api.drop-self.test/gateway",
		wellknown: "https://old.drop-self.test",
	};
	seed(
		{
			[fromUid]: {
				serverurls: {...sharedApi},
				email,
				auth_mode: "cookie",
				id: "acct-1",
				loggedin: true,
			},
			[toUid]: {
				serverurls: {...sharedApi, wellknown: "https://new.drop-self.test"},
				email,
				token: "t-incumbent",
				id: "acct-1",
				loggedin: true,
			},
		},
		{
			[fromUid]: {
				to: toUid,
				serverurls: {...sharedApi},
				id: "acct-1",
				token: null,
				at: Date.now(),
			},
		},
	);

	getBulkUsers();

	// The fold itself stands: the incumbent kept, the arrival dropped, no warn.
	expect(Object.keys(storedUsers())).toEqual([toUid]);
	expect(warn).not.toHaveBeenCalled();
	// The self-race exemption: the dropped arrival's slot is the incumbent's own account's.
	expect(JSON.parse(localStorage.getItem("userinfos")!).pendingLogouts).toBeUndefined();
});

it("the self-race exemption needs a proven email: two undefined emails still record", () => {
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	// The 12-03 self-race pin's shape with BOTH emails missing: undefined === undefined is
	// not a proof (the exemption is fail-closed on unprovable fields) — the dropped
	// arrival's cookie must be recorded for the next start to end.
	const email = "sweep2@example.test";
	const fromUid = uid(email, "old.drop-self2.test");
	const toUid = uid(email, "new.drop-self2.test");
	const sharedApi = {
		api: "https://api.drop-self2.test/v9",
		cdn: "https://old.drop-self2.test/cdn",
		gateway: "wss://api.drop-self2.test/gateway",
		wellknown: "https://old.drop-self2.test",
	};
	seed(
		{
			[fromUid]: {
				serverurls: {...sharedApi},
				auth_mode: "cookie",
				id: "acct-2",
				loggedin: true,
			},
			[toUid]: {
				serverurls: {...sharedApi, wellknown: "https://new.drop-self2.test"},
				token: "t-incumbent",
				id: "acct-2",
				loggedin: true,
			},
		},
		{
			[fromUid]: {
				to: toUid,
				serverurls: {...sharedApi},
				id: "acct-2",
				token: null,
				at: Date.now(),
			},
		},
	);

	getBulkUsers();

	// The fold itself stands (the incumbent kept, the arrival dropped, no warn); only the
	// recording changes.
	expect(warn).not.toHaveBeenCalled();
	expect(JSON.parse(localStorage.getItem("userinfos")!).pendingLogouts).toEqual({
		"api.drop-self2.test": {
			api: "https://api.drop-self2.test/v9",
			attempts: 0,
			since: expect.any(Number),
		},
	});
});

it("rekeyUsersSnapshot tolerates absent info (defensive)", () => {
	// No boot path hands undefined here today: the snapshot hook registers after the
	// Localuser class body, so the boot fold (inside the static init) never fires it —
	// the earlier before-class placement died in the closure on every boot fold and is
	// gone. The tolerance is defensive for future callers, and it must no-op, not throw.
	expect(() => rekeyUsersSnapshot(undefined, "a", "b")).not.toThrow();
	expect(() => rekeyUsersSnapshot(null, "a", "b")).not.toThrow();
});

it("rekeyUsersSnapshot refuses to move a live instance that has not adopted", () => {
	const oldUid = uid("sweep@example.test", "old.sweep.test");
	const newUid = uid("sweep@example.test", "new.sweep.test");
	// The hook's "only the key is stale" premise is adoption's, not a fold's: a
	// mid-session fold (embed.ts runs getBulkUsers post-boot) fires the hook under a live
	// instance whose uid is still the from-key. Moving it would strand the snapshot with
	// key N and a uid-O value; the instance's own D2 adoption re-fires the hook once it
	// moves.
	const live = new Specialuser(record("old.sweep.test"));
	const snapshot: Record<string, unknown> = {[oldUid]: live};
	rekeyUsersSnapshot({currentuser: null, users: snapshot}, oldUid, newUid);
	expect(Object.keys(snapshot)).toEqual([oldUid]);

	// The adoption shape still moves: the instance's uid already names the new key.
	const adopted = new Specialuser(record("new.sweep.test"));
	const snapshot2: Record<string, unknown> = {[oldUid]: adopted};
	rekeyUsersSnapshot({currentuser: null, users: snapshot2}, oldUid, newUid);
	expect(Object.keys(snapshot2)).toEqual([newUid]);
	expect(snapshot2[newUid]).toBe(adopted);
});

it("a post-insert ledger with the superseded hop deleted folds nothing and writes nothing (TASK-200)", () => {
	const wUid = uid("sweep@example.test", "w.supersede.test");
	const xUid = uid("sweep@example.test", "x.supersede.test");
	const yUid = uid("sweep@example.test", "y.supersede.test");
	// The producer's own shape, post-amendment: X→Y recorded first, then the same account
	// arriving at X by a real adoption (W→X, anchor-agreeing) — the insert supersedes X→Y.
	// The sweep then sees a record at X with only a W→X entry: nothing names X as a
	// fromUid, so the read folds nothing and writes nothing.
	const users = {[xUid]: record("x.supersede.test")};
	let entries = insertRekey({}, xUid, ledgerEntry("y.supersede.test"), users);
	entries = insertRekey(entries, wUid, ledgerEntry("x.supersede.test"), users);
	expect(entries[xUid]).toBeUndefined();
	seed(users, entries);
	// Armed after the seed: the spy must see the read's writes, not the seed's.
	const setItem = vi.spyOn(Storage.prototype, "setItem");

	const json = getBulkUsers();

	expect(Object.keys(json.users)).toEqual([xUid]);
	expect(Object.keys(storedUsers())).toEqual([xUid]);
	expect(storedRekeys()[yUid]).toBeUndefined();
	expect(storedRekeys()[wUid]).toMatchObject({to: xUid});
	expect(setItem).not.toHaveBeenCalledWith("userinfos", expect.any(String));
});

it("rekeyLedger's open-coded record gate stays in step with isStoredRecord", () => {
	// The ledger module imports nothing from the app, so its record gate is an open-coded
	// mirror of isStoredRecord kept in step by hand: every shape isStoredRecord rejects
	// must be rejected by the anchor rule too, or the ledger's verdicts and the rekey
	// paths' diverge on the corrupt shapes.
	for (const v of [undefined, null, 0, "", false, 5]) {
		expect(isStoredRecord(v)).toBe(false);
		// The gate's declared parameter type names a record; the mirror exists to answer
		// junk shapes without throwing, so the table feeds them deliberately.
		expect(
			rekeyAnchorFieldsMatch({id: undefined, token: "t"}, v as {id?: unknown; token?: unknown}),
		).toBe(false);
	}
	// Positive control: a record passes both gates (the anchor logic itself decides the
	// match; the gate only keeps junk out).
	expect(isStoredRecord({token: "t"})).toBe(true);
	expect(rekeyAnchorFieldsMatch({id: undefined, token: "t"}, {token: "t"})).toBe(true);
});

it("a cookie arrival dropped onto a same-host same-id null-email token incumbent records nothing (null-null proof, 12-04)", () => {
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	// The 12-04 relax of the self-race proof: two records AFFIRMATIVELY email-less (null on
	// both sides) with the same string id are provably the same account — a defensive
	// shape: this client's producers write email only as a string (adduser), so affirmative
	// nulls reach the proof from foreign stores, where the proof is the string id plus the
	// hostname slot. Two undefineds are still not a
	// proof (the 12-03 pin above): the dropped arrival here must not be recorded — it is
	// the incumbent's own account's live session.
	const fromUid = "null" + "https://old.drop-null.test";
	const toUid = "null" + "https://new.drop-null.test";
	const sharedApi = {
		api: "https://api.drop-null.test/v9",
		cdn: "https://old.drop-null.test/cdn",
		gateway: "wss://api.drop-null.test/gateway",
		wellknown: "https://old.drop-null.test",
	};
	seed(
		{
			[fromUid]: {
				serverurls: {...sharedApi},
				email: null,
				auth_mode: "cookie",
				id: "acct-null",
				loggedin: true,
			},
			[toUid]: {
				serverurls: {...sharedApi, wellknown: "https://new.drop-null.test"},
				email: null,
				token: "t-incumbent",
				id: "acct-null",
				loggedin: true,
			},
		},
		{
			[fromUid]: {
				to: toUid,
				serverurls: {...sharedApi},
				id: "acct-null",
				token: null,
				at: Date.now(),
			},
		},
	);

	getBulkUsers();

	// The fold itself stands: the incumbent kept, the arrival dropped, no warn.
	expect(Object.keys(storedUsers())).toEqual([toUid]);
	expect(warn).not.toHaveBeenCalled();
	// The null-null proof: the dropped arrival's slot is the incumbent's own account's —
	// nothing recorded.
	expect(JSON.parse(localStorage.getItem("userinfos")!).pendingLogouts).toBeUndefined();
});

it("the self-race exemption rejects mixed email shapes: null vs undefined still records (PR #263 low)", () => {
	vi.spyOn(console, "warn").mockImplementation(() => {});
	vi.spyOn(console, "error").mockImplementation(() => {});
	const sharedApi = {
		api: "https://api.drop-mix1.test/v9",
		cdn: "https://old.drop-mix1.test/cdn",
		gateway: "wss://api.drop-mix1.test/gateway",
		wellknown: "https://old.drop-mix1.test",
	};
	const mover = new Specialuser({
		serverurls: {...sharedApi},
		token: "t-mover",
		id: "acct-mix1",
		loggedin: true,
	});
	const newUid = "undefined" + "https://new.drop-mix1.test";
	seed({
		[mover.uid]: {
			serverurls: {...sharedApi},
			token: "t-mover",
			id: "acct-mix1",
			loggedin: true,
		},
		[newUid]: {
			serverurls: {...sharedApi, wellknown: "https://new.drop-mix1.test"},
			email: null,
			auth_mode: "cookie",
			id: "acct-mix1",
			loggedin: true,
		},
	});

	// Adoption replaces the cookie record at newUid directly, invoking sameAccountProof on
	// replaced (email: null) vs this.json (email: undefined): mixed email is NOT a proof.
	expect(
		mover.adoptMovedInstanceUrls({...sharedApi, wellknown: "https://new.drop-mix1.test"}),
	).toBe(true);
	expect(JSON.parse(localStorage.getItem("userinfos")!).pendingLogouts).toEqual({
		"api.drop-mix1.test": {
			api: "https://api.drop-mix1.test/v9",
			attempts: 0,
			since: expect.any(Number),
		},
	});
});

it("the self-race exemption rejects mixed email shapes: null vs string still records (PR #263 low)", () => {
	vi.spyOn(console, "warn").mockImplementation(() => {});
	vi.spyOn(console, "error").mockImplementation(() => {});
	const sharedApi = {
		api: "https://api.drop-mix2.test/v9",
		cdn: "https://old.drop-mix2.test/cdn",
		gateway: "wss://api.drop-mix2.test/gateway",
		wellknown: "https://old.drop-mix2.test",
	};
	const mover = new Specialuser({
		serverurls: {...sharedApi},
		email: "mix@example.test",
		token: "t-mover",
		id: "acct-mix2",
		loggedin: true,
	});
	const newUid = "mix@example.test" + "https://new.drop-mix2.test";
	seed({
		[mover.uid]: {
			serverurls: {...sharedApi},
			email: "mix@example.test",
			token: "t-mover",
			id: "acct-mix2",
			loggedin: true,
		},
		[newUid]: {
			serverurls: {...sharedApi, wellknown: "https://new.drop-mix2.test"},
			email: null,
			auth_mode: "cookie",
			id: "acct-mix2",
			loggedin: true,
		},
	});

	// Adoption replaces the cookie record at newUid directly, invoking sameAccountProof on
	// replaced (email: null) vs this.json (email: "mix@example.test"): mixed email is NOT a proof.
	expect(
		mover.adoptMovedInstanceUrls({...sharedApi, wellknown: "https://new.drop-mix2.test"}),
	).toBe(true);
	expect(JSON.parse(localStorage.getItem("userinfos")!).pendingLogouts).toEqual({
		"api.drop-mix2.test": {
			api: "https://api.drop-mix2.test/v9",
			attempts: 0,
			since: expect.any(Number),
		},
	});
});

it("a twin pair linked by a multi-hop chain is a recorded move chain, not a duplicate (TASK-200 review 5)", () => {
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const wUid = uid("sweep@example.test", "w.twinchain.test");
	const xUid = uid("sweep@example.test", "x.twinchain.test");
	const yUid = uid("sweep@example.test", "y.twinchain.test");
	// Two records sharing one id anchor at W and Y, linked only by the chain W→X→Y — no
	// direct W→Y entry. W's record is cookie-mode with a cross-host entry, so the fold
	// declines it and both records SURVIVE to the twin scan (it runs post-fold, :517): the
	// one-hop skip missed this pair and warned, and the bounded forward walk on both sides
	// recognizes the recorded move chain.
	seed(
		{
			[wUid]: {...record("w.twinchain.test"), auth_mode: "cookie"},
			[yUid]: record("y.twinchain.test"),
		},
		{
			[wUid]: ledgerEntry("x.twinchain.test"),
			[xUid]: ledgerEntry("y.twinchain.test"),
		},
	);
	const bytes = localStorage.getItem("userinfos");
	const setItem = vi.spyOn(Storage.prototype, "setItem");
	setItem.mockClear();

	getBulkUsers();

	// The fold declined the cookie record (cross-host) and wrote nothing: both records are
	// still twin candidates at the scan.
	expect(localStorage.getItem("userinfos")).toBe(bytes);
	expect(warn).not.toHaveBeenCalledWith(
		"machloket: two stored records share one credential anchor with no ledger entry; named, not folded",
		expect.anything(),
		expect.anything(),
	);
});
