import {afterEach, expect, it, vi} from "vitest";
import {drain} from "../test/setup";

// Design doc D8 (a logout ends the account in every tab): remove() tombstones what it
// deletes and resolves through the re-key ledger in both directions.
// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("../localuser");
const {
	Specialuser,
	adduser,
	getBulkUsers,
	handleRekeyStorageEvent,
	rekeyStoredUsers,
	resetFoldWarnsForTests,
	resetInMemoryMovesForTests,
} = await import("./utils.js");
const {resetSettingOverlayForTests} = await import("./storage/settingOverlay");
const {recordRequests} = await import("../test/setup");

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

const stored = () => JSON.parse(localStorage.getItem("userinfos")!);
const storedUsers = () => stored().users ?? {};
const storedRekeys = () => stored().rekeys ?? {};
const storedRemovals = () => stored().removals ?? {};

const storedUserinfos = localStorage.getItem("userinfos");
afterEach(() => {
	vi.restoreAllMocks();
	if (storedUserinfos !== null) localStorage.setItem("userinfos", storedUserinfos);
	else localStorage.removeItem("userinfos");
	resetSettingOverlayForTests();
	resetFoldWarnsForTests();
	resetInMemoryMovesForTests();
});

it("remove() tombstones the key it deletes, in the same write", async () => {
	const email = "plain@remove.test";
	const user = new Specialuser({serverurls: urls("plain.remove.test"), email, token: "t1"});
	seed({[user.uid]: {serverurls: urls("plain.remove.test"), email, token: "t1"}});

	await user.remove();

	expect(storedUsers()[user.uid]).toBeUndefined();
	expect(storedRemovals()[user.uid]).toMatchObject({at: expect.any(Number)});
});

/** A stale tab still keyed at the old uid, while the account's record moved to the new one. */
function movedAccount(
	label: string,
	opts?: {entryId?: string; toRecord?: Record<string, unknown>},
) {
	const email = `${label}@forward.test`;
	const oldUid = uid(email, `https://old.${label}.test`);
	const newUid = uid(email, `https://new.${label}.test`);
	seed(
		{
			[newUid]: opts?.toRecord ?? {
				serverurls: urls(`new.${label}.test`),
				email,
				token: "mover-token",
				id: "same-id",
				loggedin: true,
			},
		},
		{
			[oldUid]: {
				to: newUid,
				serverurls: urls(`new.${label}.test`),
				id: opts?.entryId ?? "same-id",
				token: null,
				at: 1,
			},
		},
	);
	const stale = new Specialuser({
		serverurls: urls(`old.${label}.test`),
		email,
		token: "stale-token",
		id: "same-id",
	});
	return {email, oldUid, newUid, stale};
}

it("forward: a stale-keyed remover also removes the record its key moved to, tombstoning both", async () => {
	const {oldUid, newUid, stale} = movedAccount("fwd");
	vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, {status: 204}));

	await stale.remove();

	// Without the forward resolution the record at the moved-to key survives: the logout in
	// this tab would leave the account live in every tab keyed at the new uid.
	expect(storedUsers()[newUid]).toBeUndefined();
	expect(storedRemovals()[oldUid]).toBeDefined();
	expect(storedRemovals()[newUid]).toBeDefined();
	expect(storedRekeys()[oldUid]).toBeUndefined();
});

it("forward: a positive id mismatch at the entry leaves the moved-to record alone", async () => {
	const {oldUid, newUid, stale} = movedAccount("fwdmismatch", {entryId: "other-id"});

	await stale.remove();

	expect(storedUsers()[newUid]).toMatchObject({id: "same-id"});
	expect(storedRemovals()[newUid]).toBeUndefined();
	expect(storedRemovals()[oldUid]).toBeDefined();
});

it("forward: the moved-to cookie record's session is handed to pendingLogouts", async () => {
	const label = "fwdcookie";
	const {newUid, stale} = movedAccount(label, {
		toRecord: {
			serverurls: urls(`new.${label}.test`),
			email: `${label}@forward.test`,
			id: "same-id",
			auth_mode: "cookie",
			loggedin: true,
		},
	});

	await stale.remove();

	expect(storedUsers()[newUid]).toBeUndefined();
	// The header remover's own logout never reached the cookie on the moved-to host.
	expect(stored().pendingLogouts).toMatchObject({
		[`new.${label}.test`]: {
			api: urls(`new.${label}.test`).api,
			attempts: 0,
			since: expect.any(Number),
		},
	});
});

it("forward: a moved-to header record holding another token gets its own logout (TASK-225)", async () => {
	const {stale} = movedAccount("fwdheader");
	const fetchSpy = vi
		.spyOn(globalThis, "fetch")
		.mockResolvedValue(new Response(null, {status: 204}));

	await stale.remove();

	await vi.waitFor(() => {
		const call = fetchSpy.mock.calls.find(([input]) =>
			String(input).startsWith(urls("new.fwdheader.test").api + "/auth/logout"),
		);
		if (!call) throw new Error("no logout sent to the moved-to instance");
		const headers = new Headers((call[1] as RequestInit | undefined)?.headers);
		expect(headers.get("Authorization")).toBe("mover-token");
	});
});

it("forward: a moved-to record holding the remover's own token sends no second logout", async () => {
	const label = "fwdsame";
	const {newUid, stale} = movedAccount(label, {
		toRecord: {
			serverurls: urls(`new.${label}.test`),
			email: `${label}@forward.test`,
			token: "stale-token",
			id: "same-id",
			loggedin: true,
		},
	});
	const fetchSpy = vi
		.spyOn(globalThis, "fetch")
		.mockResolvedValue(new Response(null, {status: 204}));

	await stale.remove();
	await drain();

	// The forward removal ran (so the no-fetch below is the same-token skip, not a skipped
	// resolution).
	expect(storedUsers()[newUid]).toBeUndefined();
	expect(fetchSpy).not.toHaveBeenCalled();
});

/** A two-hop ledger A → B → C with the record at C: the transient chain the fold leaves when
 * a batch re-key moved one account twice (B emptied, the head entry still naming it). */
function chainedAccount(label: string) {
	const email = `${label}@chain.test`;
	const keyOf = (hop: string) => uid(email, `https://${hop}.${label}.test`);
	const [a, b, c] = [keyOf("a"), keyOf("b"), keyOf("c")];
	const entry = (to: string, hop: string) => ({
		to,
		serverurls: urls(`${hop}.${label}.test`),
		id: "same-id",
		token: null,
		at: 1,
	});
	seed(
		{
			[c]: {
				serverurls: urls(`c.${label}.test`),
				email,
				token: "c-token",
				id: "same-id",
				loggedin: true,
			},
		},
		{[a]: entry(b, "b"), [b]: entry(c, "c")},
	);
	const at = (hop: string, token: string) =>
		new Specialuser({serverurls: urls(`${hop}.${label}.test`), email, token, id: "same-id"});
	return {a, b, c, at};
}

it("backward through a chain: the mover's logout tombstones every absent hop, so the head tab can't resurrect it", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const {a, b, at} = chainedAccount("bchain");
	const mover = at("c", "c-token");
	const stale = at("a", "a-token");

	await mover.remove();

	expect(storedRemovals()[a]).toBeDefined();
	expect(storedRekeys()[a]).toBeUndefined();
	// The stale tab at A saves: without A's tombstone, D2 converges it through A → B and lands
	// the logged-out account at B.
	expect(stale.tryUpdateLocal()).toBe(false);
	expect(storedUsers()[a]).toBeUndefined();
	expect(storedUsers()[b]).toBeUndefined();
});

it("forward through a chain: the head tab's logout ends the record at the chain's end", async () => {
	vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, {status: 204}));
	const {a, b, c, at} = chainedAccount("fchain");
	const stale = at("a", "a-token");

	await stale.remove();

	expect(storedUsers()[c]).toBeUndefined();
	expect(storedRemovals()[c]).toBeDefined();
	expect(storedRemovals()[b]).toBeDefined();
	expect(storedRemovals()[a]).toBeDefined();
	expect(storedRekeys()).toEqual({});
});

it("a forward-removed record's logout goes to its api with the trailing slash trimmed", async () => {
	const label = "fwdslash";
	const {stale} = movedAccount(label, {
		toRecord: {
			serverurls: {...urls(`new.${label}.test`), api: `https://new.${label}.test/v9/`},
			email: `${label}@forward.test`,
			token: "mover-token",
			id: "same-id",
			loggedin: true,
		},
	});
	const fetchSpy = vi
		.spyOn(globalThis, "fetch")
		.mockResolvedValue(new Response(null, {status: 204}));

	await stale.remove();

	await vi.waitFor(() => {
		const sent = fetchSpy.mock.calls.map(([input]) => String(input));
		expect(sent).toContain(`https://new.${label}.test/v9/auth/logout`);
	});
});

it("an ended-elsewhere refusal writes nothing, not even the fields fallback past an overlay-held removal", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const {saveAccounts} = await import("./storage/settingOverlay");
	const email = "overlay@ended.test";
	const user = new Specialuser({serverurls: urls("overlay.test"), email, token: "old"});
	seed({[user.uid]: {serverurls: urls("overlay.test"), email, token: "old"}});
	// The removal is refused by the browser store and lives only in this page's overlay; the
	// raw store still holds the record.
	const refuse = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
		throw new DOMException("full", "QuotaExceededError");
	});
	saveAccounts(JSON.stringify({currentuser: null, users: {}, removals: {[user.uid]: {at: 1}}}));
	refuse.mockRestore();

	user.json.token = "new";
	expect(user.tryUpdateLocal()).toBe(false);

	expect(storedUsers()[user.uid].token).toBe("old");
});

it("backward: a remover at the moved-to key tombstones the absent old key", async () => {
	const email = "back@backward.test";
	const oldUid = uid(email, "https://old.back.test");
	const mover = new Specialuser({
		serverurls: urls("new.back.test"),
		email,
		token: "mover-token",
		id: "same-id",
	});
	seed(
		{[mover.uid]: {serverurls: urls("new.back.test"), email, token: "mover-token", id: "same-id"}},
		{
			[oldUid]: {
				to: mover.uid,
				serverurls: urls("new.back.test"),
				id: "same-id",
				token: null,
				at: 1,
			},
		},
	);

	await mover.remove();

	// Without it, a stale tab at the old key reads users, rekeys and removals all absent there
	// and re-adds the account the mover just logged out.
	expect(storedRemovals()[oldUid]).toBeDefined();
	expect(storedRemovals()[mover.uid]).toBeDefined();
});

it("backward: an occupied old key is a live landing, never tombstoned (review r2 #3)", async () => {
	const email = "occ@backward.test";
	const oldUid = uid(email, "https://old.occ.test");
	const mover = new Specialuser({
		serverurls: urls("new.occ.test"),
		email,
		token: "mover-token",
		id: "same-id",
	});
	seed(
		{
			[mover.uid]: {serverurls: urls("new.occ.test"), email, token: "mover-token", id: "same-id"},
			[oldUid]: {serverurls: urls("old.occ.test"), email, token: "fresh-token", id: "same-id"},
		},
		{
			[oldUid]: {
				to: mover.uid,
				serverurls: urls("new.occ.test"),
				id: "same-id",
				token: null,
				at: 1,
			},
		},
	);

	await mover.remove();

	expect(storedUsers()[oldUid]).toMatchObject({token: "fresh-token"});
	expect(storedRemovals()[oldUid]).toBeUndefined();
});

it("backward: an entry proving another account (id mismatch) tombstones nothing at its old key", async () => {
	const email = "mis@backward.test";
	const oldUid = uid(email, "https://old.mis.test");
	const mover = new Specialuser({
		serverurls: urls("new.mis.test"),
		email,
		token: "mover-token",
		id: "same-id",
	});
	seed(
		{[mover.uid]: {serverurls: urls("new.mis.test"), email, token: "mover-token", id: "same-id"}},
		{
			[oldUid]: {
				to: mover.uid,
				serverurls: urls("new.mis.test"),
				id: "other-id",
				token: null,
				at: 1,
			},
		},
	);

	await mover.remove();

	expect(storedRemovals()[oldUid]).toBeUndefined();
});

function seedWithRemovals(users: Record<string, unknown>, removals: Record<string, unknown>) {
	localStorage.setItem("userinfos", JSON.stringify({currentuser: null, users, removals}));
}

it("a stale tab's save after a logout elsewhere refuses instead of resurrecting the account", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const email = "resurrect@save.test";
	const user = new Specialuser({serverurls: urls("resurrect.save.test"), email, token: "dead"});
	seedWithRemovals({}, {[user.uid]: {at: 1}});

	expect(user.tryUpdateLocal()).toBe(false);

	expect(storedUsers()[user.uid]).toBeUndefined();
	expect(storedRemovals()[user.uid]).toEqual({at: 1});
});

it("in a refused re-key window, a removal at the window key alone is the removal", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const email = "window@save.test";
	const oldUid = uid(email, "https://old.window.test");
	const user = new Specialuser({serverurls: urls("new.window.test"), email, token: "dead"});
	user.storeKeyUid = oldUid;
	seedWithRemovals({}, {[oldUid]: {at: 1}});

	expect(user.tryUpdateLocal()).toBe(false);

	expect(storedUsers()[user.uid]).toBeUndefined();
	expect(storedUsers()[oldUid]).toBeUndefined();
});

it("a present window key keeps the window's live save, and its landing clears the stale tombstone", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const email = "livewindow@save.test";
	const oldUid = uid(email, "https://old.livewindow.test");
	const user = new Specialuser({serverurls: urls("new.livewindow.test"), email, token: "live"});
	user.storeKeyUid = oldUid;
	seedWithRemovals(
		{[oldUid]: {serverurls: urls("old.livewindow.test"), email, token: "live"}},
		// An old logout at the new key, before this account moved there.
		{[user.uid]: {at: 1}},
	);

	expect(user.tryUpdateLocal()).toBe(true);

	expect(storedUsers()[user.uid]).toMatchObject({token: "live"});
	expect(storedUsers()[oldUid]).toBeUndefined();
	// The invariant: a live landing at a key ends its removal, or a later erasure there would
	// read the stale tombstone and end this live account.
	expect(storedRemovals()[user.uid]).toBeUndefined();
});

it("an absent key with no tombstone keeps today's re-add (the control)", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const email = "readd@save.test";
	const user = new Specialuser({serverurls: urls("readd.save.test"), email, token: "t"});
	seedWithRemovals({}, {"someone-else@x.testhttps://x.test": {at: 1}});

	expect(user.tryUpdateLocal()).toBe(true);

	expect(storedUsers()[user.uid]).toMatchObject({token: "t"});
});

it("an adoption on a logged-out-elsewhere account refuses before moving any identity", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "adopt@ended.test";
	const user = new Specialuser({serverurls: urls("old.adopt.test"), email, token: "dead"});
	const oldUid = user.uid;
	seedWithRemovals({}, {[oldUid]: {at: 1}});

	expect(user.adoptMovedInstanceUrls(urls("new.adopt.test"))).toBe(false);

	// Nothing moved: not the store, not the instance's identity or URLs.
	expect(user.uid).toBe(oldUid);
	expect(user.serverurls.wellknown).toBe("https://old.adopt.test");
	expect(storedUsers()[uid(email, "https://new.adopt.test")]).toBeUndefined();
	expect(storedRekeys()[oldUid]).toBeUndefined();
});

it("a landed adoption clears a stale tombstone at the key it lands on", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "adoptland@ended.test";
	const user = new Specialuser({serverurls: urls("old.adoptland.test"), email, token: "live"});
	const newUid = uid(email, "https://new.adoptland.test");
	seedWithRemovals(
		{[user.uid]: {serverurls: urls("old.adoptland.test"), email, token: "live"}},
		{[newUid]: {at: 1}},
	);

	expect(user.adoptMovedInstanceUrls(urls("new.adoptland.test"))).toBe(true);

	expect(storedUsers()[newUid]).toMatchObject({token: "live"});
	expect(storedRemovals()[newUid]).toBeUndefined();
});

it("a fresh login (adduser) clears the tombstone at its key: the only way back for a removed account", () => {
	const email = "relogin@ended.test";
	const key = uid(email, "https://relogin.test");
	seedWithRemovals({}, {[key]: {at: 1}});

	adduser({serverurls: urls("relogin.test"), email, token: "fresh"});

	expect(storedUsers()[key]).toMatchObject({token: "fresh"});
	expect(storedRemovals()[key]).toBeUndefined();
});

it("a fold landing at a ledger entry's target clears the tombstone there", () => {
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "fold@ended.test";
	const oldUid = uid(email, "https://old.fold.test");
	const newUid = uid(email, "https://new.fold.test");
	localStorage.setItem(
		"userinfos",
		JSON.stringify({
			currentuser: null,
			users: {[oldUid]: {serverurls: urls("old.fold.test"), email, token: "t", id: "same-id"}},
			rekeys: {
				[oldUid]: {
					to: newUid,
					serverurls: urls("new.fold.test"),
					id: "same-id",
					token: null,
					at: 1,
				},
			},
			removals: {[newUid]: {at: 1}},
		}),
	);

	getBulkUsers();

	expect(storedUsers()[newUid]).toMatchObject({token: "t"});
	expect(storedRemovals()[newUid]).toBeUndefined();
});

it("rekeyStoredUsers clears the tombstone at each key it moves a record to", () => {
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "batch@ended.test";
	const staleKey = uid(email, "https://stale.batch.test");
	const freshUid = uid(email, "https://fresh.batch.test");
	const info: {users: Record<string, unknown>; removals?: unknown} = {
		users: {[staleKey]: {serverurls: urls("fresh.batch.test"), email, token: "t"}},
		removals: {[freshUid]: {at: 1}, [staleKey]: {at: 1}},
	};

	rekeyStoredUsers(info);

	expect(info.users[freshUid]).toBeDefined();
	expect((info.removals as Record<string, unknown>)[freshUid]).toBeUndefined();
});

it("the heal refuses onto a tombstoned target: a stale re-add after the move's record was logged out", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "heal@ended.test";
	const oldUid = uid(email, "https://old.heal.test");
	const mover = new Specialuser({
		serverurls: urls("new.heal.test"),
		email,
		token: "t",
		id: "same-id",
	});
	const toUid = mover.uid;
	seedWithRemovals(
		{[oldUid]: {serverurls: urls("old.heal.test"), email, token: "t", id: "same-id"}},
		{[toUid]: {at: 1}},
	);

	expect(mover.healInterleavedMove(oldUid, toUid, {id: "same-id", token: null}, 0)).toBe(false);

	expect(storedUsers()[toUid]).toBeUndefined();
	expect(storedRemovals()[toUid]).toEqual({at: 1});
});

it("a stale tab's refused save ends the instance: logged out in memory, one logout with its own token (D8 outcome)", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "info").mockImplementation(() => {});
	const email = "outcome@save.test";
	const user = new Specialuser({
		serverurls: urls("outcome.save.test"),
		email,
		token: "dead",
		loggedin: true,
	});
	seedWithRemovals({}, {[user.uid]: {at: 1}});
	const logouts = recordRequests("https://outcome.save.test/v9/auth/logout");

	expect(user.tryUpdateLocal()).toBe(false);

	expect(user.json.loggedin).toBe(false);
	await vi.waitFor(() => expect(logouts).toHaveLength(1));
	expect(logouts[0].headers.get("Authorization")).toBe("dead");
	// Idempotent per instance: a second refused save sends nothing more.
	expect(user.tryUpdateLocal()).toBe(false);
	await new Promise((resolve) => setTimeout(resolve, 20));
	expect(logouts).toHaveLength(1);
	expect(storedUsers()[user.uid]).toBeUndefined();
});

it("an adoption refused as ended-elsewhere ends the instance too (D8 outcome)", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "adoptend@ended.test";
	const user = new Specialuser({
		serverurls: urls("old.adoptend.test"),
		email,
		token: "dead",
		loggedin: true,
	});
	seedWithRemovals({}, {[user.uid]: {at: 1}});
	const logouts = recordRequests("https://old.adoptend.test/v9/auth/logout");

	expect(user.adoptMovedInstanceUrls(urls("new.adoptend.test"))).toBe(false);

	expect(user.json.loggedin).toBe(false);
	await vi.waitFor(() => expect(logouts).toHaveLength(1));
});

it("after this tab's own remove(), a later save is refused quietly: no second logout, no error log", async () => {
	const error = vi.spyOn(console, "error").mockImplementation(() => {});
	const info = vi.spyOn(console, "info").mockImplementation(() => {});
	const email = "own@remove.test";
	const user = new Specialuser({
		serverurls: urls("own.remove.test"),
		email,
		token: "own",
		loggedin: true,
	});
	seed({[user.uid]: {serverurls: urls("own.remove.test"), email, token: "own"}});
	const logouts = recordRequests("https://own.remove.test/v9/auth/logout");

	await user.remove();
	expect(user.tryUpdateLocal()).toBe(false);
	await new Promise((resolve) => setTimeout(resolve, 20));

	// This tab ran the logout itself: the outcome has nothing left to end, and the refusal is
	// the expected state of a removed account, not an error.
	expect(logouts).toHaveLength(0);
	expect(error).not.toHaveBeenCalled();
	expect(info).toHaveBeenCalled();
	expect(storedUsers()[user.uid]).toBeUndefined();
});

it("forward: the moved-to key leaves the store's pointer and this tab's pick", async () => {
	vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, {status: 204}));
	const {newUid, stale} = movedAccount("fwdpick");
	const blob = stored();
	blob.currentuser = newUid;
	localStorage.setItem("userinfos", JSON.stringify(blob));
	sessionStorage.setItem("currentuser", newUid);

	try {
		await stale.remove();

		expect(stored().currentuser).toBeNull();
		expect(sessionStorage.getItem("currentuser")).toBeNull();
	} finally {
		sessionStorage.removeItem("currentuser");
	}
});

it("forward: a removal through the ledger disarms the mover memory aimed at the forward key", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, {status: 204}));
	const email = "disarmfwd@forward.test";
	const o = uid(email, "https://o.disarmfwd.test");
	const x = uid(email, "https://x.disarmfwd.test");
	const n = uid(email, "https://n.disarmfwd.test");
	const record = (host: string) => ({
		serverurls: urls(host),
		email,
		token: "m-token",
		id: "same-id",
		loggedin: true,
	});
	// O → X already landed; the mover at X then adopts N, arming its memory X → N and
	// compressing the ledger to O → N, X → N.
	seed(
		{[x]: record("x.disarmfwd.test")},
		{[o]: {to: x, serverurls: urls("x.disarmfwd.test"), id: "same-id", token: null, at: 1}},
	);
	const mover = new Specialuser(record("x.disarmfwd.test"));
	expect(mover.adoptMovedInstanceUrls({...urls("n.disarmfwd.test")})).toBe(true);
	expect(storedRekeys()[o]?.to).toBe(n);
	// A stale instance still at O logs out: forward resolution removes N, and the memory armed
	// at X aims at N — not one of the remover's own keys.
	const stale = new Specialuser({...record("o.disarmfwd.test"), token: "o-token"});
	await stale.remove();
	expect(storedUsers()[n]).toBeUndefined();

	// A stale tab's re-add at X: the interleave signature on its face.
	const reAdd = {currentuser: null, users: {[x]: record("x.disarmfwd.test")}};
	localStorage.setItem("userinfos", JSON.stringify(reAdd));
	handleRekeyStorageEvent(new StorageEvent("storage", {key: "userinfos", newValue: "{}"}));

	// Disarmed: nothing heals the logged-out account back onto N.
	expect(storedUsers()).toEqual(reAdd.users);
	expect(storedUsers()[n]).toBeUndefined();
});

it("this tab's own logout ends only the sessions it logged out: a same-tab instance at a backward key holding another token still gets its logout", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	vi.spyOn(console, "info").mockImplementation(() => {});
	const {at} = chainedAccount("bmark");
	const mover = at("c", "c-token");
	const twin = at("c", "c-token");
	const stale = at("a", "a-token");
	const staleLogouts = recordRequests("https://a.bmark.test/v9/auth/logout");
	const moverLogouts = recordRequests("https://c.bmark.test/v9/auth/logout");

	await mover.remove();
	expect(twin.tryUpdateLocal()).toBe(false);
	expect(stale.tryUpdateLocal()).toBe(false);

	// The twin holds the token the remover logged out: nothing more to end.
	await new Promise((resolve) => setTimeout(resolve, 20));
	expect(moverLogouts).toHaveLength(0);
	// The stale instance's token was never logged out by this removal: the outcome ends it.
	expect(stale.json.loggedin).toBe(false);
	await vi.waitFor(() => expect(staleLogouts).toHaveLength(1));
	expect(staleLogouts[0].headers.get("Authorization")).toBe("a-token");
});

it("remove() eagerly disarms chained in-memory moves whose target was tombstoned backward (D8 slice-1 low 1)", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "disarmchain@example.test";
	const a = uid(email, "https://a.disarmchain.test");
	const b = uid(email, "https://b.disarmchain.test");
	const c = uid(email, "https://c.disarmchain.test");
	const record = (host: string) => ({
		serverurls: urls(host),
		email,
		token: "m-token",
		id: "same-id",
		loggedin: true,
	});
	seed({[a]: record("a.disarmchain.test")});
	// moverAB adopts A → B and stays at B (inMemoryMoves arms A → B for moverAB).
	const moverAB = new Specialuser(record("a.disarmchain.test"));
	expect(moverAB.adoptMovedInstanceUrls({...urls("b.disarmchain.test")})).toBe(true);
	// A twin at B adopts B → C (ledger compresses to A → C, B → C; inMemoryMoves arms B → C).
	const moverBC = new Specialuser(record("b.disarmchain.test"));
	expect(moverBC.adoptMovedInstanceUrls({...urls("c.disarmchain.test")})).toBe(true);

	// Logout at C tombstones C, A, and B backward; A → B must be disarmed alongside B → C.
	await moverBC.remove();
	expect(storedUsers()[c]).toBeUndefined();
	expect(stored().removals?.[a]).toBeDefined();
	expect(stored().removals?.[b]).toBeDefined();

	// Even if a stale bulk write erases tombstones and re-adds A, moverAB's A → B arm is
	// already disarmed and cannot resurrect the logged-out account onto B.
	const reAdd = {currentuser: null, users: {[a]: record("a.disarmchain.test")}};
	localStorage.setItem("userinfos", JSON.stringify(reAdd));
	handleRekeyStorageEvent(new StorageEvent("storage", {key: "userinfos", newValue: "{}"}));

	expect(storedUsers()[b]).toBeUndefined();
	expect(storedUsers()).toEqual(reAdd.users);
});

it("backward fixed-point loop carries the chain-end record's anchor through absent intermediate hops (D8 slice-1 low 2)", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "banchor@example.test";
	const a = uid(email, "https://a.banchor.test");
	const b = uid(email, "https://b.banchor.test");
	const c = uid(email, "https://c.banchor.test");
	// Stored record at C already carries id "real-id", while the remover instance in memory is
	// pre-READY (no id on this.json). Uncompressed ledger has A → B (unrelated stranger-id)
	// and B → C (real-id), with A and B absent.
	seed(
		{
			[c]: {
				serverurls: urls("c.banchor.test"),
				email,
				token: "c-token",
				id: "real-id",
				loggedin: true,
			},
		},
		{
			[a]: {
				to: b,
				serverurls: urls("b.banchor.test"),
				id: "stranger-id",
				token: null,
				at: 1,
			},
			[b]: {
				to: c,
				serverurls: urls("c.banchor.test"),
				id: "real-id",
				token: null,
				at: 2,
			},
		},
	);
	const preReadyMover = new Specialuser({
		serverurls: urls("c.banchor.test"),
		email,
		token: "c-token",
		loggedin: true,
	});

	await preReadyMover.remove();

	// B matched C's real-id record and is tombstoned; A's entry proves stranger-id against C's
	// propagated anchor and must NOT be tombstoned (falling back to pre-READY this.json would
	// have skipped the id mismatch and poisoned A).
	expect(stored().removals?.[c]).toBeDefined();
	expect(stored().removals?.[b]).toBeDefined();
	expect(stored().removals?.[a]).toBeUndefined();
});
