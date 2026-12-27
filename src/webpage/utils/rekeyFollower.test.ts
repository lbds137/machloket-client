import {afterEach, expect, it, vi} from "vitest";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("../localuser");
const {
	Specialuser,
	accountEndedElsewhere,
	handleRekeyStorageEvent,
	moveChannelDraftKeys,
	moveLiveSpecialusersInMemory,
	onIdentityMoved,
	rekeyFollowerRegisteredForTests,
	rekeyStoredUsers,
	resetFoldWarnsForTests,
	resetInMemoryMovesForTests,
} = await import("./utils.js");
const {cookieModeHosts} = await import("./accountHeaders.js");
const {resetSettingOverlayForTests} = await import("./storage/settingOverlay");
const {noteActiveAccount, resetUnauthorizedNavForTests} = await import("./apiFetch.js");
const {pageNav} = await import("./netUtils.js");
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

const uid = (email: string, host: string) => email + "https://" + host;

function seed(users: Record<string, unknown>, rekeys?: Record<string, unknown>) {
	localStorage.setItem(
		"userinfos",
		JSON.stringify({currentuser: null, users, ...(rekeys ? {rekeys} : {})}),
	);
}

const storedUsers = () => JSON.parse(localStorage.getItem("userinfos")!).users ?? {};
const storedRekeys = () => JSON.parse(localStorage.getItem("userinfos")!).rekeys ?? {};

const quota = () => new DOMException("The quota has been exceeded.", "QuotaExceededError");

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

/** A live instance of an account another tab logged out: its key absent and tombstoned. */
function endedFixture(host: string, extra: Record<string, unknown> = {}) {
	const email = `${host.split(".")[0]}@example.test`;
	const key = uid(email, host);
	const seedBlob = JSON.stringify({currentuser: null, users: {}, removals: {[key]: {at: 1}}});
	localStorage.setItem("userinfos", seedBlob);
	const live = new Specialuser({
		serverurls: urls(host),
		email,
		token: `${host}-token`,
		id: "ended-id",
		loggedin: true,
		...extra,
	});
	return {key, live, seedBlob};
}

it("no ledger entry, own key tombstoned: the live instance ends — logged out in memory, one logout, the route (D8)", async () => {
	// The owner's ruling ("end it everywhere"): a logout in another tab ends this tab's session.
	vi.spyOn(console, "error").mockImplementation(() => {});
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const go = vi.spyOn(pageNav, "go").mockImplementation(() => {});
	resetUnauthorizedNavForTests();
	const {key, live, seedBlob} = endedFixture("ended.follow.test");
	const logouts = recordRequests("https://ended.follow.test/v9/auth/logout");
	noteActiveAccount(key);

	drive();

	expect(live.json.loggedin).toBe(false);
	await vi.waitFor(() => expect(go).toHaveBeenCalledWith("/login"));
	expect(logouts).toHaveLength(1);
	expect(logouts[0].headers.get("Authorization")).toBe("ended.follow.test-token");
	// The tombstone path, not the ambiguous one: no warn for this account (instances earlier
	// tests left alive still warn for theirs), and nothing written.
	const noEntryWarns = () =>
		warn.mock.calls.filter((call) => String(call[0]).includes("absent with no ledger entry"));
	expect(noEntryWarns().filter((call) => call[1] === key)).toEqual([]);
	expect(localStorage.getItem("userinfos")).toBe(seedBlob);

	// Idempotent per live instance: a second event sends nothing and routes nowhere new.
	drive();
	await new Promise((resolve) => setTimeout(resolve, 20));
	expect(logouts).toHaveLength(1);
	expect(go).toHaveBeenCalledTimes(1);
	resetUnauthorizedNavForTests();
});

it("an ended account that is not the page's active one is logged out but never routes (D8)", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const go = vi.spyOn(pageNav, "go").mockImplementation(() => {});
	resetUnauthorizedNavForTests();
	const {live} = endedFixture("ended.inactive.test");
	const logouts = recordRequests("https://ended.inactive.test/v9/auth/logout");
	// The invite/template/oauth2 pages run no account: the route must not yank them.

	drive();

	expect(live.json.loggedin).toBe(false);
	await vi.waitFor(() => expect(logouts).toHaveLength(1));
	await new Promise((resolve) => setTimeout(resolve, 20));
	expect(go).not.toHaveBeenCalled();
	resetUnauthorizedNavForTests();
});

it("an ended cookie account sends no logout: the cookie may belong to a newer login (D8)", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const go = vi.spyOn(pageNav, "go").mockImplementation(() => {});
	resetUnauthorizedNavForTests();
	const {key, live} = endedFixture("ended.cookie.test", {auth_mode: "cookie", token: undefined});
	const logouts = recordRequests("https://ended.cookie.test/v9/auth/logout");
	noteActiveAccount(key);

	drive();

	expect(live.json.loggedin).toBe(false);
	await vi.waitFor(() => expect(go).toHaveBeenCalledWith("/login"));
	expect(logouts).toHaveLength(0);
	resetUnauthorizedNavForTests();
});

it("two live instances holding one token send one logout (D8: deduplicated by token)", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	vi.spyOn(pageNav, "go").mockImplementation(() => {});
	resetUnauthorizedNavForTests();
	const {live} = endedFixture("ended.twice.test");
	const twin = new Specialuser({...live.json, serverurls: urls("ended.twice.test")});
	const logouts = recordRequests("https://ended.twice.test/v9/auth/logout");

	drive();

	expect(live.json.loggedin).toBe(false);
	expect(twin.json.loggedin).toBe(false);
	await vi.waitFor(() => expect(logouts).toHaveLength(1));
	await new Promise((resolve) => setTimeout(resolve, 20));
	expect(logouts).toHaveLength(1);
	resetUnauthorizedNavForTests();
});

it("a switch away while the logout is out suppresses the route (D8: the active check runs after the await)", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const go = vi.spyOn(pageNav, "go").mockImplementation(() => {});
	resetUnauthorizedNavForTests();
	const {key} = endedFixture("ended.switch.test");
	let answer!: (response: Response) => void;
	const logouts = recordRequests(
		"https://ended.switch.test/v9/auth/logout",
		() => new Promise<Response>((resolve) => (answer = resolve)),
	);
	noteActiveAccount(key);

	drive();
	await vi.waitFor(() => expect(logouts).toHaveLength(1));
	noteActiveAccount(uid("other@example.test", "ended.switch.test"));
	answer(new Response(null, {status: 401}));
	await new Promise((resolve) => setTimeout(resolve, 20));

	expect(go).not.toHaveBeenCalled();
	resetUnauthorizedNavForTests();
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

it("a logged-out mover's armed heal cannot be re-armed by a stale tab's re-add", async () => {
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
	await mover.remove();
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

it("a chained move defers at the converged target and spends whole on the uid shift: nothing writes at the superseded target", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "chain@example.test";
	const mover = new Specialuser({
		serverurls: urls("old.chain.test"),
		email,
		token: "mover-token",
		id: "same-id",
	});
	const oldUid = mover.uid;
	const newUidN = uid(email, "n.chain.test");
	seed({
		[oldUid]: {
			serverurls: urls("old.chain.test"),
			email,
			token: "mover-token",
			id: "same-id",
			loggedin: true,
		},
	});
	// One tab re-keys twice: O→N lands (arming O→N), then N→M lands on the same instance
	// (arming N→M). The O→N memory is now superseded — the record's true location is M.
	expect(mover.adoptMovedInstanceUrls({...urls("n.chain.test")})).toBe(true);
	expect(mover.uid).toBe(newUidN);
	expect(mover.adoptMovedInstanceUrls({...urls("m.chain.test")})).toBe(true);
	const moverUid = mover.uid;
	const finalRecord = JSON.parse(JSON.stringify(storedUsers()[moverUid]));

	// A stale tab re-adds O (anchor-matching) and drops the ledger; the M record survives.
	const interleave = () =>
		localStorage.setItem(
			"userinfos",
			JSON.stringify({
				currentuser: null,
				users: {
					[oldUid]: {
						serverurls: urls("old.chain.test"),
						email,
						token: "mover-token",
						id: "same-id",
						loggedin: true,
					},
					[moverUid]: finalRecord,
				},
			}),
		);
	interleave();

	drive();

	// The O→N heal is superseded: the M-derived record must NOT appear at N (without the
	// guard the account duplicates across N and M)...
	expect(storedUsers()[newUidN]).toBeUndefined();
	// ...the M record is byte-identical to its seed...
	expect(JSON.stringify(storedUsers()[moverUid])).toBe(JSON.stringify(finalRecord));
	// ...and no O→N entry appeared (the ledger stays dropped).
	expect(storedRekeys()[oldUid]).toBeUndefined();
	expect(storedRekeys()[newUidN]).toBeUndefined();
	expect(Object.keys(storedRekeys())).toEqual([]);

	// The same interleave shape again heals nothing — the chain stayed armed at the
	// converged target (M holds the record); the spend happens at the uid shift below.
	interleave();
	drive();
	expect(storedUsers()[newUidN]).toBeUndefined();
	expect(JSON.stringify(storedUsers()[moverUid])).toBe(JSON.stringify(finalRecord));
	expect(storedRekeys()[oldUid]).toBeUndefined();

	// The spend stage: put the instance back on N (moveIdentityInMemory arms nothing)
	// and re-seed with the O record ONLY, then drive. uid ≠ finalTo now — the uid-shift
	// check spends the chain whole, store untouched. This stage alone does not
	// discriminate (an armed-but-unspent chain bails on the same uid check and also
	// writes nothing); the next stage proves the spend.
	mover.moveIdentityInMemory({...urls("n.chain.test")});
	expect(mover.uid).toBe(newUidN);
	localStorage.setItem(
		"userinfos",
		JSON.stringify({
			currentuser: null,
			users: {
				[oldUid]: {
					serverurls: urls("old.chain.test"),
					email,
					token: "mover-token",
					id: "same-id",
					loggedin: true,
				},
			},
		}),
	);
	const oOnlyBytes = localStorage.getItem("userinfos");
	drive();
	expect(localStorage.getItem("userinfos")).toBe(oOnlyBytes);
	expect(storedUsers()[newUidN]).toBeUndefined();
	expect(Object.keys(storedRekeys())).toEqual([]);

	// The spend's proof, discriminating (review 2, F5): an armed-but-unspent chain
	// would still write here — the instance back at M matches the chain's finalTo, so
	// the uid-shift bail would not fire and the heal would land at M. Nothing does:
	// the stage above consumed the whole chain, and O stays the store's only record.
	mover.moveIdentityInMemory({...urls("m.chain.test")});
	expect(mover.uid).toBe(moverUid);
	localStorage.setItem(
		"userinfos",
		JSON.stringify({
			currentuser: null,
			users: {
				[oldUid]: {
					serverurls: urls("old.chain.test"),
					email,
					token: "mover-token",
					id: "same-id",
					loggedin: true,
				},
			},
		}),
	);
	drive();
	expect(storedUsers()[moverUid]).toBeUndefined();
	expect(storedUsers()[oldUid].token).toBe("mover-token");
	expect(Object.keys(storedRekeys())).toEqual([]);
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

it("a refused-window instance (uid moved, record at the old key) takes the present-key skip: no warn", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "window@example.test";
	const inst = new Specialuser({
		serverurls: urls("old.window.test"),
		email,
		token: "tok",
		id: "same-id",
	});
	const oldUid = inst.uid;
	seed({
		[oldUid]: {
			serverurls: urls("old.window.test"),
			email,
			token: "tok",
			id: "same-id",
			loggedin: true,
		},
	});
	// A NO-OVERLAY refused adoption puts the instance in a re-key's refused window: the uid
	// has already moved, the raw store's record still sits at the old key (storeKeyUid), and
	// nothing armed (refusals arm nothing). A record JSON can't serialise refuses the write
	// before writeAccounts runs, so the session overlay holds nothing — the raw store is
	// what a foreign event's fresh read sees.
	inst.json.localuserStore = {guilds: {m: {note: 1n}}};
	expect(inst.adoptMovedInstanceUrls({...urls("new.window.test")})).toBe(false);
	expect(inst.uid).toBe(uid(email, "new.window.test"));

	const bytes = localStorage.getItem("userinfos");
	drive();

	// The present-key skip: the record is in the store at the window's key, so the entry
	// pass treats the instance as converged — no "absent with no ledger entry" warn on the
	// moved uid, and nothing converged or wrote. (The pass may warn about live instances
	// left over from earlier tests in this file, whose uids this seed does not hold.)
	const relevant = warn.mock.calls.filter((call) =>
		call.some((arg) => typeof arg === "string" && arg.includes(email)),
	);
	expect(relevant).toEqual([]);
	expect(localStorage.getItem("userinfos")).toBe(bytes);
});

it("a null record at the adoption target key is replaced by the recovery, not thrown on", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "nulladopt@example.test";
	const mover = new Specialuser({
		serverurls: urls("old.nulladopt.test"),
		email,
		token: "mover-token",
		id: "same-id",
	});
	const oldUid = mover.uid;
	const newUid = uid(email, "new.nulladopt.test");
	// The corrupt-store shape the read-time fold skips without removing (F1): the recovery
	// must neither throw on it nor mistake it for a stale duplicate token.
	seed({[newUid]: null});

	expect(mover.adoptMovedInstanceUrls({...urls("new.nulladopt.test")})).toBe(true);

	expect(storedUsers()[newUid].token).toBe("mover-token");
	expect(storedUsers()[oldUid]).toBeUndefined();
	expect(warn).not.toHaveBeenCalled();
});

it("a null record at an armed move's old key stays armed instead of throwing", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	// A silencer only: this file's earlier tests leave live instances whose fold warns fire
	// during any later drive(), so warn-count assertions are unsound here.
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "nullarm@example.test";
	const mover = new Specialuser({
		serverurls: urls("old.nullarm.test"),
		email,
		token: "mover-token",
		id: "same-id",
	});
	const oldUid = mover.uid;
	const newUid = uid(email, "new.nullarm.test");
	seed({
		[oldUid]: {
			serverurls: urls("old.nullarm.test"),
			email,
			token: "mover-token",
			id: "same-id",
			loggedin: true,
		},
	});

	// The landed adoption arms the mover memory.
	expect(mover.adoptMovedInstanceUrls({...urls("new.nullarm.test")})).toBe(true);

	// The erasing interleave leaves the corrupt-store null at the old key, nothing at the
	// new key, no ledger: nothing is provably this move's record — the heal stays armed.
	localStorage.setItem("userinfos", JSON.stringify({currentuser: null, users: {[oldUid]: null}}));

	expect(() => drive()).not.toThrow();

	// No heal fired: the null is not the mover's record, and the store is untouched —
	// silently, as corrupt-store junk stays armed (D8 item 6.5).
	expect(storedUsers()[newUid]).toBeUndefined();
	expect(storedUsers()[oldUid]).toBeNull();

	// The arming SURVIVED the null: restore the move's own anchor-matching interleave shape
	// and the heal lands on the next drive — a pass that spent the memory on the null would
	// fail here.
	seed({
		[oldUid]: {
			serverurls: urls("old.nullarm.test"),
			email,
			token: "mover-token",
			id: "same-id",
			loggedin: true,
		},
	});
	drive();
	expect(storedUsers()[newUid].token).toBe("mover-token");
	expect(storedUsers()[oldUid]).toBeUndefined();
});

it("a null record at an armed move's old key spends whole when the final target is tombstoned (D8 item 6.2)", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "nulltomb@example.test";
	const mover = new Specialuser({
		serverurls: urls("old.nulltomb.test"),
		email,
		token: "mover-token",
		id: "same-id",
	});
	const oldUid = mover.uid;
	const newUid = uid(email, "new.nulltomb.test");
	const record = {
		serverurls: urls("old.nulltomb.test"),
		email,
		token: "mover-token",
		id: "same-id",
		loggedin: true,
	};
	seed({[oldUid]: record});

	expect(mover.adoptMovedInstanceUrls({...urls("new.nulltomb.test")})).toBe(true);

	// Corrupt-store null at old key, absent final target carrying a tombstone: 6.2 outranks 6.5
	// and spends the component whole.
	localStorage.setItem(
		"userinfos",
		JSON.stringify({currentuser: null, users: {[oldUid]: null}, removals: {[newUid]: {at: 1}}}),
	);
	expect(() => drive()).not.toThrow();
	expect(storedUsers()[newUid]).toBeUndefined();

	// Prove the arm was spent: even if a later stale write drops the tombstone and restores a
	// matching record at oldUid, nothing heals onto newUid.
	staleBulkWrite({[oldUid]: record});
	const bytes = localStorage.getItem("userinfos");
	drive();
	expect(localStorage.getItem("userinfos")).toBe(bytes);
	expect(storedUsers()[newUid]).toBeUndefined();
});

it("an entry whose target key holds no record warns as hostile state and touches nothing", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "ghost@example.test";
	const oldUid = uid(email, "old.ghost.test");
	const ghostUid = uid(email, "ghost.ghost.test");
	const seedString = JSON.stringify({
		currentuser: null,
		users: {},
		rekeys: {
			[oldUid]: {
				to: ghostUid,
				serverurls: urls("ghost.ghost.test"),
				id: "same-id",
				token: null,
				at: 1,
			},
		},
	});
	localStorage.setItem("userinfos", seedString);
	const stale = new Specialuser({
		serverurls: urls("old.ghost.test"),
		email,
		token: "stale-token",
		id: "same-id",
	});

	drive();

	expect(stale.uid).toBe(oldUid);
	expect(warn).toHaveBeenCalledWith(
		"machloket: re-key ledger names a move onto a key that holds no record; not converging",
		oldUid,
		ghostUid,
	);
	expect(localStorage.getItem("userinfos")).toBe(seedString);
});

it("an entry inconsistent with its own URLs warns and does not move", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "deriv@example.test";
	const oldUid = uid(email, "old.deriv.test");
	const newUid = uid(email, "new.deriv.test");
	const seedString = JSON.stringify({
		currentuser: null,
		users: {
			[newUid]: {
				serverurls: urls("new.deriv.test"),
				email,
				token: "mover-token",
				id: "same-id",
				loggedin: true,
			},
		},
		rekeys: {
			[oldUid]: {
				// Names newUid as the target but carries a third host's urls: the entry's own
				// URLs derive another key than the one it names.
				to: newUid,
				serverurls: urls("third.deriv.test"),
				id: "same-id",
				token: null,
				at: 1,
			},
		},
	});
	localStorage.setItem("userinfos", seedString);
	const stale = new Specialuser({
		serverurls: urls("old.deriv.test"),
		email,
		token: "stale-token",
		id: "same-id",
	});

	drive();

	expect(stale.uid).toBe(oldUid);
	expect(warn).toHaveBeenCalledWith(
		"machloket: re-key ledger entry inconsistent with its own URLs; not converging",
		oldUid,
		newUid,
	);
	expect(localStorage.getItem("userinfos")).toBe(seedString);
});

it("an entry whose URLs do not normalise is dropped by the ledger reader: no throw escapes", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "garbage@example.test";
	const oldUid = uid(email, "old.garbage.test");
	const newUid = uid(email, "new.garbage.test");
	const seedString = JSON.stringify({
		currentuser: null,
		users: {
			[newUid]: {
				serverurls: urls("new.garbage.test"),
				email,
				token: "mover-token",
				id: "same-id",
				loggedin: true,
			},
		},
		rekeys: {
			[oldUid]: {
				// Hostile urls in the entry: the api slot is not a URL at all.
				to: newUid,
				serverurls: {
					api: "not a url",
					cdn: "https://cdn.garbage.test",
					gateway: "wss://gateway.garbage.test",
					wellknown: "https://new.garbage.test",
				},
				id: "same-id",
				token: null,
				at: 1,
			},
		},
	});
	localStorage.setItem("userinfos", seedString);
	const stale = new Specialuser({
		serverurls: urls("old.garbage.test"),
		email,
		token: "stale-token",
		id: "same-id",
	});

	expect(() => drive()).not.toThrow();

	// The hostile entry never reaches the derivation check: readRekeys' validEntry requires
	// all four URLs to parse, so it drops the entry first, and the instance sees the
	// absent-entry warn. (The derivation catch is defense-in-depth — normaliseInstanceUrls
	// re-parses the same strings validEntry already validated.) Fail-closed either way: no
	// move, no throw out of the handler.
	expect(warn).toHaveBeenCalledWith(
		"machloket: live account's stored key is absent with no ledger entry; not converging",
		oldUid,
	);
	expect(stale.uid).toBe(oldUid);
});

it("a cookie-mode instance whose entry moves across api hosts skips silently", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "cookieskip@example.test";
	const oldUid = uid(email, "old.cookieskip.test");
	const newUid = uid(email, "new.cookieskip.test");
	const seedString = JSON.stringify({
		currentuser: null,
		users: {
			[newUid]: {
				serverurls: urls("new.cookieskip.test"),
				email,
				token: null,
				id: "same-id",
				loggedin: true,
			},
		},
		rekeys: {
			[oldUid]: {
				to: newUid,
				serverurls: urls("new.cookieskip.test"),
				id: "same-id",
				token: null,
				at: 1,
			},
		},
	});
	localStorage.setItem("userinfos", seedString);
	const cookie = new Specialuser({
		serverurls: urls("old.cookieskip.test"),
		email,
		auth_mode: "cookie",
		id: "same-id",
	});

	drive();

	expect(cookie.uid).toBe(oldUid);
	// Silent: the cookie lives at its own api host, so no warn and no move. (The pass may
	// warn about live instances left over from earlier tests in this file.)
	const relevant = warn.mock.calls.filter((call) =>
		call.some((arg) => typeof arg === "string" && arg.includes(email)),
	);
	expect(relevant).toEqual([]);
	expect(localStorage.getItem("userinfos")).toBe(seedString);
});

it("an entry whose target is held by another account warns and does not move", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "otheracct@example.test";
	const otherEmail = "someone-else@example.test";
	const oldUid = uid(email, "old.otheracct.test");
	const newUid = uid(email, "new.otheracct.test");
	const seedString = JSON.stringify({
		currentuser: null,
		users: {
			// Two independent instances can mint the same id: a different email at the target
			// key means the record there is not this account's moved record.
			[newUid]: {
				serverurls: urls("new.otheracct.test"),
				email: otherEmail,
				token: "mover-token",
				id: "same-id",
				loggedin: true,
			},
		},
		rekeys: {
			[oldUid]: {
				to: newUid,
				serverurls: urls("new.otheracct.test"),
				id: "same-id",
				token: null,
				at: 1,
			},
		},
	});
	localStorage.setItem("userinfos", seedString);
	const stale = new Specialuser({
		serverurls: urls("old.otheracct.test"),
		email,
		token: "stale-token",
		id: "same-id",
	});

	drive();

	expect(stale.uid).toBe(oldUid);
	expect(warn).toHaveBeenCalledWith(
		"machloket: re-key ledger names a move onto a key held by another account",
		email,
		otherEmail,
	);
	expect(localStorage.getItem("userinfos")).toBe(seedString);
});

it("an entry whose anchor mismatches the instance skips silently (no warn, no move)", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "anchorfade@example.test";
	const oldUid = uid(email, "old.anchorfade.test");
	const newUid = uid(email, "new.anchorfade.test");
	const seedString = JSON.stringify({
		currentuser: null,
		users: {
			[newUid]: {
				serverurls: urls("new.anchorfade.test"),
				email,
				token: "mover-token",
				id: "same-id",
				loggedin: true,
			},
		},
		rekeys: {
			[oldUid]: {
				// Not provably the moved account (a pre-READY re-login at the old wellknown):
				// D2's silent posture — its next save takes D2's path.
				to: newUid,
				serverurls: urls("new.anchorfade.test"),
				id: "entry-id",
				token: null,
				at: 1,
			},
		},
	});
	localStorage.setItem("userinfos", seedString);
	const stale = new Specialuser({
		serverurls: urls("old.anchorfade.test"),
		email,
		token: "stale-token",
		id: "mine",
	});

	drive();

	expect(stale.uid).toBe(oldUid);
	const relevant = warn.mock.calls.filter((call) =>
		call.some((arg) => typeof arg === "string" && arg.includes(email)),
	);
	expect(relevant).toEqual([]);
	expect(localStorage.getItem("userinfos")).toBe(seedString);
});

it("the entry-path mover carries the instance's authCookie flag onto the new urls", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "carry@example.test";
	// A wellknown-only move: both api URLs sit on the same host, so the flag's subject — the
	// host's cookie offering — did not change with the move.
	const oldUrls = {
		api: "https://api.carry.test/v9",
		cdn: "https://cdn.carry.test",
		gateway: "wss://api.carry.test",
		wellknown: "https://old.carry.test",
		authCookie: true,
	};
	const newUrls = {
		api: "https://api.carry.test/v9",
		cdn: "https://cdn2.carry.test",
		gateway: "wss://api.carry.test",
		wellknown: "https://new.carry.test",
	};
	const oldUid = uid(email, "old.carry.test");
	const newUid = uid(email, "new.carry.test");
	const seedString = JSON.stringify({
		currentuser: null,
		users: {
			[newUid]: {
				serverurls: {...newUrls},
				email,
				token: "mover-token",
				id: "same-id",
				loggedin: true,
			},
		},
		rekeys: {
			[oldUid]: {
				to: newUid,
				serverurls: {...newUrls},
				id: "same-id",
				token: null,
				at: 1,
			},
		},
	});
	localStorage.setItem("userinfos", seedString);
	const stale = new Specialuser({
		serverurls: {...oldUrls},
		email,
		token: "stale-token",
		id: "same-id",
	});

	drive();

	// The convergence moved the instance in memory, and the moved instance's json carries
	// the flag: a same-host move does not forget the host offers cookie sessions.
	expect(stale.uid).toBe(newUid);
	expect(stale.json.serverurls.authCookie).toBe(true);
	// The entry pass writes nothing; the store bytes are unchanged.
	expect(localStorage.getItem("userinfos")).toBe(seedString);
	expect(warn).not.toHaveBeenCalledWith(
		"machloket: re-key ledger names a move onto a key that holds no record; not converging",
		oldUid,
		newUid,
	);
});

it("a quota-refused window (overlay holds the re-keyed map) takes the present-key skip: no warn", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "overlay@example.test";
	const inst = new Specialuser({
		serverurls: urls("old.overlay.test"),
		email,
		token: "tok",
		id: "same-id",
	});
	const oldUid = inst.uid;
	seed({
		[oldUid]: {
			serverurls: urls("old.overlay.test"),
			email,
			token: "tok",
			id: "same-id",
			loggedin: true,
		},
	});
	// A QUOTA refused adoption: writeAccounts stored the re-keyed map (record at the new
	// key, ledger entry O→N) in the session overlay before rethrowing, and reads prefer
	// the overlay — the fresh read holds the record at uid while storeKeyUid names the
	// old key the overlay map no longer has.
	const realSetItem = Storage.prototype.setItem;
	vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
		if (this === localStorage && key === "userinfos") throw quota();
		return realSetItem.call(this, key, value);
	});
	expect(inst.adoptMovedInstanceUrls({...urls("new.overlay.test")})).toBe(false);
	expect(inst.uid).toBe(uid(email, "new.overlay.test"));

	const bytes = localStorage.getItem("userinfos");
	drive();

	// The present-key skip, either key: the overlay window keeps the record at uid, the
	// raw-store window keeps it at storeKeyUid — no "absent with no ledger entry" warn on
	// either, and nothing converged or wrote.
	const relevant = warn.mock.calls.filter((call) =>
		call.some((arg) => typeof arg === "string" && arg.includes(email)),
	);
	expect(relevant).toEqual([]);
	expect(localStorage.getItem("userinfos")).toBe(bytes);
});

it("an entry-pass convergence onto a new api host marks the moved host (r6)", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	cookieModeHosts.clear();
	const email = "entrymark@example.test";
	const oldUid = uid(email, "old.entrymark.test");
	const newUid = uid(email, "new.entrymark.test");
	const seedString = JSON.stringify({
		currentuser: null,
		users: {
			// The authority's record at the target: a cookie account on the new api host.
			[newUid]: {
				serverurls: urls("new.entrymark.test"),
				email,
				auth_mode: "cookie",
				id: "same-id",
				loggedin: true,
			},
		},
		rekeys: {
			[oldUid]: {
				to: newUid,
				serverurls: urls("new.entrymark.test"),
				id: "same-id",
				token: null,
				at: 1,
			},
		},
	});
	localStorage.setItem("userinfos", seedString);
	const stale = new Specialuser({
		serverurls: urls("old.entrymark.test"),
		email,
		token: "stale-token",
		id: "same-id",
	});

	drive();

	// The convergence itself (slice 3's behavior), and no store write rides on it...
	expect(stale.uid).toBe(newUid);
	expect(localStorage.getItem("userinfos")).toBe(seedString);
	// ...and the moved host is marked from the store's own record, without a reload: a
	// cookie-mode account on the moved host must not send unmarked requests until then.
	expect(cookieModeHosts.has("new.entrymark.test")).toBe(true);
});

it("a windowed instance converges through the entry keyed at its window key (#256 low)", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "windowkey@example.test";
	const inst = new Specialuser({
		serverurls: urls("old.windowkey.test"),
		email,
		token: "tok",
		id: "same-id",
	});
	const oldUid = inst.uid;
	seed({
		[oldUid]: {
			serverurls: urls("old.windowkey.test"),
			email,
			token: "tok",
			id: "same-id",
			loggedin: true,
		},
	});
	// A NO-OVERLAY refused adoption puts the instance in a re-key's refused window: the uid
	// has already moved, the raw store's record still sits at the old key (storeKeyUid), and
	// nothing armed (refusals arm nothing).
	inst.json.localuserStore = {guilds: {m: {note: 1n}}};
	expect(inst.adoptMovedInstanceUrls({...urls("refused.windowkey.test")})).toBe(false);
	const refusedUid = inst.uid;
	expect(refusedUid).not.toBe(oldUid);
	expect(inst.storeKeyUid).toBe(oldUid);

	// A foreign tab's move away from the key the raw store holds: the record now lives at
	// neither of the instance's keys, and the foreign write's ledger entry is keyed at the
	// RAW-STORE key (oldUid === storeKeyUid) — not at the instance's moved uid.
	const awayUid = uid(email, "away.windowkey.test");
	const seedString = JSON.stringify({
		currentuser: null,
		users: {
			[awayUid]: {
				serverurls: urls("away.windowkey.test"),
				email,
				token: "mover-token",
				id: "same-id",
				loggedin: true,
			},
		},
		rekeys: {
			[oldUid]: {
				to: awayUid,
				serverurls: urls("away.windowkey.test"),
				id: "same-id",
				token: null,
				at: 1,
			},
		},
	});
	localStorage.setItem("userinfos", seedString);
	// The tab's pick names the RAW-STORE key (the refusal contract): the convergence must
	// carry it too, and end the window.
	sessionStorage.setItem("currentuser", oldUid);
	const observed: [string, string][] = [];
	const off = onIdentityMoved((old, moved) => {
		observed.push([old, moved]);
	});

	try {
		drive();
	} finally {
		off();
	}

	// The pass converges the windowed instance (memory move + hooks fired) instead of
	// warning "absent with no ledger entry"...
	expect(inst.uid).toBe(awayUid);
	expect(observed).toEqual([[refusedUid, awayUid]]);
	// ...and, as ever on the entry path, writes nothing.
	expect(localStorage.getItem("userinfos")).toBe(seedString);
	const relevant = warn.mock.calls.filter((call) =>
		call.some((arg) => typeof arg === "string" && arg.includes(email)),
	);
	expect(relevant).toEqual([]);
	// The window CLOSES: the pick follows from either key, and the armed windowKey is
	// spent (mirroring saveFieldsQuietly's heal) — no later landed save may delete a record
	// that reappears at the old key.
	expect(sessionStorage.getItem("currentuser")).toBe(awayUid);
	expect(inst.storeKeyUid).toBeUndefined();
});

it("a same-key URL refresh (R4) with a moved api host marks the host (r6)", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	cookieModeHosts.clear();
	const email = "r4refresh@example.test";
	// The api moved behind an unchanged wellknown (the dev button's same-key refresh): no
	// identity moves, but the record's api host did.
	const oldUrls = {
		api: "https://oldapi.r4refresh.test/v9",
		cdn: "https://cdn.r4refresh.test",
		gateway: "wss://oldapi.r4refresh.test/gateway",
		wellknown: "https://same.r4refresh.test",
	};
	const newUrls = {
		api: "https://newapi.r4refresh.test/v9",
		cdn: "https://cdn2.r4refresh.test",
		gateway: "wss://newapi.r4refresh.test/gateway",
		wellknown: "https://same.r4refresh.test",
	};
	const user = new Specialuser({
		serverurls: {...oldUrls},
		email,
		auth_mode: "cookie",
		id: "same-id",
	});
	// The button's store write already landed the refreshed record at its key.
	seed({
		[user.uid]: {
			serverurls: {...newUrls},
			email,
			auth_mode: "cookie",
			id: "same-id",
			loggedin: true,
		},
	});
	expect(user.uid).toBe(uid(email, "same.r4refresh.test"));

	moveLiveSpecialusersInMemory(user.uid, user.uid, {...newUrls});

	expect(user.uid).toBe(uid(email, "same.r4refresh.test"));
	expect(cookieModeHosts.has("newapi.r4refresh.test")).toBe(true);
});

it("the storage-follower registration is absent under the test runner (MODE test)", () => {
	// Module-scope storage listeners cross-fire between Vitest's concurrently running
	// browser test files; the production-only seam must not have registered.
	expect(rekeyFollowerRegisteredForTests()).toBe(false);
});

/** Arms the TASK-204 chain fixture the way the file's landed adoptions do: one tab re-keys
 * twice, O→N then N→M, arming both moves on the same instance. Returns the three keys. */
function armChainFixture(email: string) {
	const mover = new Specialuser({
		serverurls: urls("old." + email.split("@")[0] + ".test"),
		email,
		token: "mover-token",
		id: "same-id",
	});
	const oldUid = mover.uid;
	seed({
		[oldUid]: {
			serverurls: urls("old." + email.split("@")[0] + ".test"),
			email,
			token: "mover-token",
			id: "same-id",
			loggedin: true,
		},
	});
	expect(mover.adoptMovedInstanceUrls({...urls("n." + email.split("@")[0] + ".test")})).toBe(true);
	expect(mover.adoptMovedInstanceUrls({...urls("m." + email.split("@")[0] + ".test")})).toBe(true);
	return {
		oldUid,
		nUid: uid(email, "n." + email.split("@")[0] + ".test"),
		mUid: uid(email, "m." + email.split("@")[0] + ".test"),
		mover,
	};
}

/** The stale bulk write the chain pins interleave with: only `users` survives the write —
 * the ledger and every other key are erased. */
function staleBulkWrite(users: Record<string, unknown>) {
	localStorage.setItem("userinfos", JSON.stringify({currentuser: null, users}));
}

const chainRecord = (host: string, email: string) => ({
	serverurls: urls(host),
	email,
	token: "mover-token",
	id: "same-id",
	loggedin: true,
});

it("a chained pair heals once, composed: the stale bulk write lands the whole O→M re-key (TASK-204)", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	// A silencer only: this file's earlier tests leave live instances whose fold warns fire
	// during any later drive(), so warn-count assertions are unsound here.
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "compose@example.test";
	const {oldUid, mUid} = armChainFixture(email);

	// The filed shape: the stale bulk write leaves O present and anchor-matching, N absent,
	// M absent, ledger erased.
	staleBulkWrite({[oldUid]: chainRecord("old.compose.test", email)});

	drive();

	// The chain healed as ONE unit, from its head straight to the final target: M holds the
	// instance's payload, O is gone, and the re-inserted entry names O→M.
	expect(storedUsers()[mUid].token).toBe("mover-token");
	expect(storedUsers()[oldUid]).toBeUndefined();
	expect(storedRekeys()[oldUid]).toMatchObject({to: mUid, id: "same-id"});
	const bytes = localStorage.getItem("userinfos");

	// Termination: the chain's memory was spent whole — a second event no-ops.
	drive();
	expect(localStorage.getItem("userinfos")).toBe(bytes);
});

it("a chained pair with every key absent spends whole and resurrects nothing (TASK-204)", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "composegone@example.test";
	const {oldUid} = armChainFixture(email);

	// A logout removed the account: neither O, nor N, nor M, no ledger.
	staleBulkWrite({});

	drive();

	// Nothing resurrected (a logout must not be laundered back into a session).
	expect(storedUsers()).toEqual({});

	// The chain was spent whole: restoring O at the OLD anchor and driving again heals
	// nothing — only a NEW armed move may heal.
	staleBulkWrite({[oldUid]: chainRecord("old.composegone.test", email)});
	const bytes = localStorage.getItem("userinfos");
	drive();
	expect(localStorage.getItem("userinfos")).toBe(bytes);
	expect(Object.keys(storedUsers())).toEqual([oldUid]);
	expect(storedRekeys()).toEqual({});
});

it("a chain with the mid key's record surviving heals composed from that hop (TASK-204)", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "composemid@example.test";
	const {nUid, mUid} = armChainFixture(email);

	// The stale bulk write left N's record (matching N→M's armed anchor) in place: O absent,
	// M absent, ledger erased.
	staleBulkWrite({[nUid]: chainRecord("n.composemid.test", email)});

	drive();

	// The heal fired from N straight to M: M holds the payload, N is gone, and the entry
	// names N→M.
	expect(storedUsers()[mUid].token).toBe("mover-token");
	expect(storedUsers()[nUid]).toBeUndefined();
	expect(storedRekeys()[nUid]).toMatchObject({to: mUid, id: "same-id"});
});

it("a converged chain stays armed and heals composed when the stale erase lands (TASK-204)", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "composeconv@example.test";
	const {oldUid, mUid} = armChainFixture(email);

	// Converged: only M holds the record. The event must write nothing — the chain stays
	// armed.
	staleBulkWrite({[mUid]: chainRecord("m.composeconv.test", email)});
	const bytes = localStorage.getItem("userinfos");
	drive();
	expect(localStorage.getItem("userinfos")).toBe(bytes);

	// Then the stale bulk write lands: O back (anchor-matching), M gone, ledger erased.
	staleBulkWrite({[oldUid]: chainRecord("old.composeconv.test", email)});

	drive();

	// The armed chain healed composed, O→M in one write.
	expect(storedUsers()[mUid].token).toBe("mover-token");
	expect(storedUsers()[oldUid]).toBeUndefined();
	expect(storedRekeys()[oldUid]).toMatchObject({to: mUid, id: "same-id"});
});

it("an entry at the chain's healing key leaves the chain armed — the entry paths own the state (TASK-204)", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "composeentry@example.test";
	const {oldUid, nUid, mUid} = armChainFixture(email);

	// The stale bulk write left O's record AND a valid ledger entry O→N: the ordinary entry
	// paths own the state.
	localStorage.setItem(
		"userinfos",
		JSON.stringify({
			currentuser: null,
			users: {[oldUid]: chainRecord("old.composeentry.test", email)},
			rekeys: {
				[oldUid]: {
					to: nUid,
					serverurls: urls("n.composeentry.test"),
					id: "same-id",
					token: null,
					at: 1,
				},
			},
		}),
	);
	const bytes = localStorage.getItem("userinfos");
	drive();

	// No heal — and the store is untouched.
	expect(localStorage.getItem("userinfos")).toBe(bytes);
	expect(storedUsers()[mUid]).toBeUndefined();

	// The chain stayed ARMED: erase the entry (the stale bulk write's next edition) and the
	// next event heals the chain composed, O→M.
	staleBulkWrite({[oldUid]: chainRecord("old.composeentry.test", email)});

	drive();

	expect(storedUsers()[mUid].token).toBe("mover-token");
	expect(storedUsers()[oldUid]).toBeUndefined();
	expect(storedRekeys()[oldUid]).toMatchObject({to: mUid, id: "same-id"});
});

it("a move-back flap leaves one live arm: the stale erase still heals composed (TASK-204 review 1)", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "flap@example.test";
	// One tab flaps O→N→O→N: three landed adoptions. A move back arming over this tab's
	// own earlier arm at the key it returns to is that arm's dead history (the
	// mover-memory mirror of the ledger's self-loop delete), so the map ends with the
	// single live arm O→N — never a same-instance armed cycle the pass mis-composes from.
	const mover = new Specialuser({
		serverurls: urls("old.flap.test"),
		email,
		token: "mover-token",
		id: "same-id",
	});
	const oldUid = mover.uid;
	seed({[oldUid]: chainRecord("old.flap.test", email)});
	expect(mover.adoptMovedInstanceUrls({...urls("n.flap.test")})).toBe(true);
	expect(mover.adoptMovedInstanceUrls({...urls("old.flap.test")})).toBe(true);
	expect(mover.adoptMovedInstanceUrls({...urls("n.flap.test")})).toBe(true);
	const nUid = uid(email, "n.flap.test");

	// The stale bulk write lands the filed shape against the LIVE arm: O present and
	// anchor-matching, N absent, ledger erased.
	staleBulkWrite({[oldUid]: chainRecord("old.flap.test", email)});

	drive();

	// The live arm healed composed: N holds the payload, O is gone, the entry names O→N.
	expect(storedUsers()[nUid].token).toBe("mover-token");
	expect(storedUsers()[oldUid]).toBeUndefined();
	expect(storedRekeys()[oldUid]).toMatchObject({to: nUid, id: "same-id"});
});

it("a twin's ledger adoption does not splice into the mover's chain: arms link same-instance only (TASK-204 review 2)", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "twinchain@example.test";
	// Tab A re-keys O→N (arming O for A). Twin tab B, still living at O, then saves: the
	// D2 guard converges it through the ledger and its adoption OVERWRITES the arm at O
	// with B's instance. A then re-keys N→M (arming N for A). The arms must not compose —
	// B's uid (N) is not the chain's final target (M) — and the mixed chain must not cost
	// A its live arm.
	const a = new Specialuser({
		serverurls: urls("old.twinchain.test"),
		email,
		token: "mover-token",
		id: "same-id",
	});
	const oldUid = a.uid;
	seed({[oldUid]: chainRecord("old.twinchain.test", email)});
	expect(a.adoptMovedInstanceUrls({...urls("n.twinchain.test")})).toBe(true);
	const nUid = uid(email, "n.twinchain.test");
	// Twin B at the old key: its save adopts through the ledger entry O→N.
	const b = new Specialuser({
		serverurls: urls("old.twinchain.test"),
		email,
		token: "mover-token",
		id: "same-id",
	});
	expect(b.uid).toBe(oldUid);
	b.updateLocal();
	expect(b.uid).toBe(nUid);
	// A moves on to M.
	expect(a.adoptMovedInstanceUrls({...urls("m.twinchain.test")})).toBe(true);
	const mUid = uid(email, "m.twinchain.test");

	// Stale bulk write: N present (anchor-matching), O and M absent, ledger erased.
	staleBulkWrite({[nUid]: chainRecord("n.twinchain.test", email)});

	drive();

	// A's N→M heal fired composed: M holds the payload, N is gone, the entry names N→M.
	// (B's overwritten arm at O stays armed on its own chain — no O record to heal.)
	expect(storedUsers()[mUid].token).toBe("mover-token");
	expect(storedUsers()[nUid]).toBeUndefined();
	expect(storedRekeys()[nUid]).toMatchObject({to: mUid, id: "same-id"});
});

it("a chain whose old key holds a mismatching record spends whole and never heals even if the mismatch clears (D8 item 6.4, Lila 2026-12-04 ruling)", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "mismatch@example.test";
	const {oldUid, mUid} = armChainFixture(email);
	// D8 item 6.4 (Lila 2026-12-04 ruling, narrowing TASK-204's chain rule fail-closed):
	// no member matches and O holds a readable record mismatching its anchor — the whole
	// component spends instead of staying armed.
	staleBulkWrite({
		[oldUid]: {...chainRecord("old.mismatch.test", email), id: "stranger-id"},
	});
	const bytes = localStorage.getItem("userinfos");
	drive();
	expect(localStorage.getItem("userinfos")).toBe(bytes);
	// Even if a later write leaves O anchor-matching again, the spent chain does not heal.
	staleBulkWrite({[oldUid]: chainRecord("old.mismatch.test", email)});
	const restoredBytes = localStorage.getItem("userinfos");
	drive();
	expect(localStorage.getItem("userinfos")).toBe(restoredBytes);
	expect(storedUsers()[mUid]).toBeUndefined();
	expect(storedUsers()[oldUid]).toBeDefined();
	expect(storedRekeys()).toEqual({});
});

it("a landed heal never leaves the next chain on a stale snapshot: it heals in the same pass (TASK-204 review 2, F1; review 3 re-read)", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "twino@example.test";
	// The twin-mixed pin's arms — O→N (B), N→M (A) — but the stale bulk write leaves
	// only O. Chain [O] heals B onto N first; healInterleavedMove reads the store into
	// its own object, so the pass's snapshot never sees that write. Judged on that
	// stale snapshot, chain [N] reads N absent and took the removal shape — A's arm
	// spent as a false "logout", A never converging (the round-1 finding; the round-2
	// guard deferred A to the next event). The re-read closes it for real: the pass
	// re-reads after a landed heal, so chain [N] finds B's record at N matching A's
	// twin anchor and heals N→M IN THE SAME PASS (review 3, item 5).
	const a = new Specialuser({
		serverurls: urls("old.twino.test"),
		email,
		token: "mover-token",
		id: "same-id",
	});
	const oldUid = a.uid;
	seed({[oldUid]: chainRecord("old.twino.test", email)});
	expect(a.adoptMovedInstanceUrls({...urls("n.twino.test")})).toBe(true);
	const nUid = uid(email, "n.twino.test");
	// Twin B at the old key: its save adopts through the ledger entry O→N.
	const b = new Specialuser({
		serverurls: urls("old.twino.test"),
		email,
		token: "mover-token",
		id: "same-id",
	});
	expect(b.uid).toBe(oldUid);
	b.updateLocal();
	expect(b.uid).toBe(nUid);
	// A moves on to M.
	expect(a.adoptMovedInstanceUrls({...urls("m.twino.test")})).toBe(true);
	const mUid = uid(email, "m.twino.test");

	// Stale bulk write: O present (anchor-matching), N and M absent, ledger erased.
	staleBulkWrite({[oldUid]: chainRecord("old.twino.test", email)});

	drive();

	// One pass, both heals composed: B's payload landed at N, then A's N→M heal moved
	// it onward — M holds it, N and O are gone. The entries tell both stories: the
	// N→M heal's insert compressed O→N into O→M (stale tabs at O skip the dead hop),
	// and its own entry N→M names the same target (under the stale-snapshot pass this
	// finds no M record at all: A's arm was spent as a "logout").
	expect(storedUsers()[mUid].token).toBe("mover-token");
	expect(storedUsers()[nUid]).toBeUndefined();
	expect(storedUsers()[oldUid]).toBeUndefined();
	expect(storedRekeys()[oldUid]).toMatchObject({to: mUid, id: "same-id"});
	expect(storedRekeys()[nUid]).toMatchObject({to: mUid, id: "same-id"});

	// The second drive asserts the settled state: every arm spent, nothing left to do.
	drive();
	expect(storedUsers()[mUid].token).toBe("mover-token");
	expect(storedUsers()[nUid]).toBeUndefined();
	expect(Object.keys(storedRekeys()).sort()).toEqual([oldUid, nUid].sort());
});

it("a cross-instance predecessor does not strip a key of head status: the same-instance chain composes head-first (TASK-204 review 2, F2)", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "headorder@example.test";
	// Map order is the trap: C arms k2→z first (slot k2), B arms k1→k2 (slot k1), then
	// B's k2→k3 OVERWRITES slot k2 in place, and T arms X→k1 (slot X). The only
	// instance-blind head is X, so the fallback walks B's chain TAIL-first: [k2,k3]
	// reads as a removal (spent), then [k1] spends whole on uid k3 ≠ finalTo k2 — B's
	// record at k1 never converges. Head status must ignore cross-instance edges: k1
	// keeps it, and the main walk composes B's chain head-first.
	const c = new Specialuser({
		serverurls: urls("k2.headorder.test"),
		email,
		token: "mover-token",
		id: "same-id",
	});
	const k2Uid = c.uid;
	seed({[k2Uid]: chainRecord("k2.headorder.test", email)});
	expect(c.adoptMovedInstanceUrls({...urls("z.headorder.test")})).toBe(true);
	const b = new Specialuser({
		serverurls: urls("k1.headorder.test"),
		email,
		token: "mover-token",
		id: "same-id",
	});
	const k1Uid = b.uid;
	seed({
		...storedUsers(),
		[k1Uid]: chainRecord("k1.headorder.test", email),
	});
	expect(b.adoptMovedInstanceUrls({...urls("k2.headorder.test")})).toBe(true);
	expect(b.uid).toBe(k2Uid);
	// B moves on to k3 — its arm lands at key k2, overwriting C's k2→z in place.
	expect(b.adoptMovedInstanceUrls({...urls("k3.headorder.test")})).toBe(true);
	const k3Uid = b.uid;
	// T arms X→k1: the cross-instance predecessor of k1.
	const t = new Specialuser({
		serverurls: urls("x.headorder.test"),
		email,
		token: "mover-token",
		id: "same-id",
	});
	const xUid = t.uid;
	seed({
		...storedUsers(),
		[xUid]: chainRecord("x.headorder.test", email),
	});
	expect(t.adoptMovedInstanceUrls({...urls("k1.headorder.test")})).toBe(true);

	// Stale bulk write: k1 present (anchor-matching), k2/k3 absent, ledger erased.
	staleBulkWrite({[k1Uid]: chainRecord("k1.headorder.test", email)});

	drive();

	// B's chain healed composed head-first: k3 holds the payload, k1 is gone, the
	// entry names k1→k3 (under the instance-blind heads this finds no k3 record —
	// B's arms were both spent).
	expect(storedUsers()[k3Uid].token).toBe("mover-token");
	expect(storedUsers()[k1Uid]).toBeUndefined();
	expect(storedRekeys()[k1Uid]).toMatchObject({to: k3Uid, id: "same-id"});
});

it("one instance's in-tree arms compose through their shared sink regardless of map order (TASK-204 review 3, finding 2)", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "inreed@example.test";
	// One tab re-keys O→N→P→N→M: the P→N revisit deletes this instance's own N→P arm
	// (the arm-site mirror), leaving arms {O→N, P→N, N→M} in map order O, P, N — a
	// TREE (two arms point into N), not a line. Map order must not matter: the
	// component's sink is N (finalTo M), its matching member is P, and the heal composes
	// P→M whole. The old chain walk spent [O,N] as a false removal (taking N→M with it),
	// then spent [P] whole on uid M ≠ finalTo N — the record stranded at P forever.
	const mover = new Specialuser({
		serverurls: urls("old.inreed.test"),
		email,
		token: "mover-token",
		id: "same-id",
	});
	const oldUid = mover.uid;
	seed({[oldUid]: chainRecord("old.inreed.test", email)});
	expect(mover.adoptMovedInstanceUrls({...urls("n.inreed.test")})).toBe(true);
	const nUid = uid(email, "n.inreed.test");
	expect(mover.adoptMovedInstanceUrls({...urls("p.inreed.test")})).toBe(true);
	const pUid = uid(email, "p.inreed.test");
	// The revisit: arming P→N deletes this instance's own N→P arm.
	expect(mover.adoptMovedInstanceUrls({...urls("n.inreed.test")})).toBe(true);
	expect(mover.uid).toBe(nUid);
	expect(mover.adoptMovedInstanceUrls({...urls("m.inreed.test")})).toBe(true);
	const mUid = mover.uid;

	// Stale bulk write: P present (anchor-matching), O/N/M absent, ledger erased.
	staleBulkWrite({[pUid]: chainRecord("p.inreed.test", email)});

	drive();

	// The tree healed composed: M holds the payload, P is gone, the entry names P→M
	// (under the chain walk this finds no M record at all — every arm spent).
	expect(storedUsers()[mUid].token).toBe("mover-token");
	expect(storedUsers()[pUid]).toBeUndefined();
	expect(storedRekeys()[pUid]).toMatchObject({to: mUid, id: "same-id"});
});

it("a deliberate move-back entry owns the state: the original arm stays armed and converges through it (TASK-204 review 4, finding 1)", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "mbgate@example.test";
	// Tab A adopts X→W (arming X→W), then a foreign tab's dev button moves the record
	// BACK to X: the record returns to X anchor-intact, the ledger now names W→X, and the
	// reverse hop X→W is deleted (insert-time supersession — round 3's fix). Round 3 lost
	// the old heal gate along with that hop: the armed tab read the empty ledger at X as
	// the interleave signature and healed the record forward to W, undoing the button and
	// never converging. The postdating return entry is the gate (review 6 scoped its
	// decline test to the fold-prune's positive id mismatch): healing stays off, the
	// entry paths own the state, and A converges onto X through it.
	const a = new Specialuser({
		serverurls: urls("x.mbgate.test"),
		email,
		token: "mover-token",
		id: "same-id",
	});
	const xUid = a.uid;
	seed({[xUid]: chainRecord("x.mbgate.test", email)});
	expect(a.adoptMovedInstanceUrls({...urls("w.mbgate.test")})).toBe(true);
	const wUid = a.uid;
	seed(
		{[xUid]: chainRecord("x.mbgate.test", email)},
		{
			[wUid]: {
				to: xUid,
				serverurls: urls("x.mbgate.test"),
				id: "same-id",
				token: null,
				at: Date.now() + 5000,
			},
		},
	);

	drive();

	// No heal: the record stays at X, the ledger stays W→X.
	expect(storedUsers()[wUid]).toBeUndefined();
	expect(Object.keys(storedRekeys())).toEqual([wUid]);
	// And the armed tab converged through the return entry, in memory: A lives at X again.
	expect(a.uid).toBe(xUid);
	// The arm sits while the return entry stands: the bytes pin the STATE (a heal would
	// rewrite them; the removal shape needs the record erased first, which this store
	// doesn't invite) — what they do not pin is the arm's internal disposition.
	const bytes2 = localStorage.getItem("userinfos");
	drive();
	expect(localStorage.getItem("userinfos")).toBe(bytes2);

	// Its remaining live disposition is the removal shape: erase everything (a genuine
	// logout) and the arm spends, resurrecting nothing.
	staleBulkWrite({});
	drive();
	expect(storedUsers()).toEqual({});
	// Spent: restoring X heals nothing more.
	seed({[xUid]: chainRecord("x.mbgate.test", email)});
	const restored = localStorage.getItem("userinfos");
	drive();
	expect(localStorage.getItem("userinfos")).toBe(restored);
	expect(storedRekeys()).toEqual({});
});

it("a stale-restored return entry predates the arm and does not block a genuine interleave heal (TASK-204 review 5, finding 2)", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "mbgate2@example.test";
	// Round 5 finding 2: the return gate read the entry's PRESENCE alone, but a genuine
	// interleave can restore an OLD W→X entry (prior flap history) through a stale tab's
	// whole-blob write — leaving the store byte-identical to the deliberate-move-back
	// shape, where the round-3 behavior (heal) was correct. The store-visible
	// discriminator is time: a deliberate return POSTDATES the arm; a stale-restored
	// entry predates it. The gate (both forms) fires only on returnEntry.at > armedAt,
	// and anchor-checks the entry against the record at the healing key; review 6 replaced
	// that conjunct with the fold-prune's decline test.
	const a = new Specialuser({
		serverurls: urls("x.mbgate2.test"),
		email,
		token: "mover-token",
		id: "same-id",
	});
	const xUid = a.uid;
	seed({[xUid]: chainRecord("x.mbgate2.test", email)});
	expect(a.adoptMovedInstanceUrls({...urls("w.mbgate2.test")})).toBe(true);
	const wUid = a.uid;
	// The stale tab's whole-blob write: the record returned to X, and the OLD W→X entry
	// (at: 1 — written long before this tab armed) came back with it.
	seed(
		{[xUid]: chainRecord("x.mbgate2.test", email)},
		{
			[wUid]: {
				to: xUid,
				serverurls: urls("x.mbgate2.test"),
				id: "same-id",
				token: null,
				at: 1,
			},
		},
	);

	drive();

	// The interleave heal fired (the round-3 behavior): W holds the payload, X is gone,
	// the re-inserted entry names X→W, and A still lives at W.
	expect(storedUsers()[wUid].token).toBe("mover-token");
	expect(storedUsers()[xUid]).toBeUndefined();
	expect(storedRekeys()[xUid]).toMatchObject({to: wUid, id: "same-id"});
	expect(a.uid).toBe(wUid);
});

it("a token-anchored deliberate return keeps blocking after READY rotates the token (TASK-204 review 6, finding)", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "mbgate3@example.test";
	// Round 6 finding: the round-5 gate anchor-MATCHED the return entry against the
	// record at the healing key — for an id-less entry that is token equality, and
	// READY breaks it (the token rotates). The gate that was closed opens at the
	// rotation, and the old arm undoes the deliberate return. The decline test is the
	// fold-prune's positive id mismatch (review 6): a postdating return entry keeps
	// blocking unless it PROVABLY names a different account. T1 (id same-id, token ta)
	// adopts X→W and arms; T2 — a fresh pre-READY login of the same account at W
	// (token tb, no id) — moves the record BACK to X, inserting the token-anchored
	// return entry W→X (T1's reverse hop is compressed through it into a self-loop
	// and deleted).
	const a = new Specialuser({
		serverurls: urls("x.mbgate3.test"),
		email,
		token: "ta",
		id: "same-id",
	});
	const xUid = a.uid;
	seed({[xUid]: chainRecord("x.mbgate3.test", email)});
	expect(a.adoptMovedInstanceUrls({...urls("w.mbgate3.test")})).toBe(true);
	const wUid = a.uid;
	const b = new Specialuser({serverurls: urls("w.mbgate3.test"), email, token: "tb"});
	const s = JSON.parse(localStorage.getItem("userinfos")!);
	s.users[wUid] = {serverurls: urls("w.mbgate3.test"), email, token: "tb", loggedin: true};
	localStorage.setItem("userinfos", JSON.stringify(s));
	await new Promise((r) => setTimeout(r, 5)); // the return postdates the arm
	expect(b.adoptMovedInstanceUrls({...urls("x.mbgate3.test")})).toBe(true);

	drive();

	// T1's first event: no heal yet — the return stands. (Before READY the record at X
	// is id-less, so it fails the id-bearing arm's anchor at healFrom selection: the
	// component stays armed and the gate itself is first reached only after READY makes
	// the record anchor-match — which is what makes the post-rotation half below the
	// discriminating red.)
	expect(storedUsers()[wUid]).toBeUndefined();
	expect(storedUsers()[xUid]?.token).toBe("tb");

	// T2 reaches READY: the id setter's real save rotates the record at X to id
	// same-id, token tb-ready.
	b.token = "tb-ready";
	b.json.token = "tb-ready";
	b.id = "same-id";

	drive();

	// The rotated token no longer matches the entry, but the return is still
	// deliberate: the gate stays closed, the record stays at X.
	expect(storedUsers()[wUid]).toBeUndefined();
	expect(storedUsers()[xUid]?.token).toBe("tb-ready");
	expect(Object.keys(storedRekeys())).toEqual([wUid]);
});

it("a cookie-converted return entry (token cleared, no id) keeps blocking the heal (TASK-204 review 6, finding — same class)", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "mbgate4@example.test";
	// clearRekeyTokensForUid nulls the return entry's token, and an entry with neither
	// id nor token matches nothing — under the round-5 anchor conjunct the gate opens
	// and the arm undoes the return (review 6 reproduced it with this stored shape
	// hand-seeded). An unprovable entry keeps blocking, exactly as it blocks the fold.
	const a = new Specialuser({
		serverurls: urls("x.mbgate4.test"),
		email,
		token: "mover-token",
		id: "same-id",
	});
	const xUid = a.uid;
	seed({[xUid]: chainRecord("x.mbgate4.test", email)});
	expect(a.adoptMovedInstanceUrls({...urls("w.mbgate4.test")})).toBe(true);
	const wUid = a.uid;
	seed(
		{[xUid]: chainRecord("x.mbgate4.test", email)},
		{
			[wUid]: {
				to: xUid,
				serverurls: urls("x.mbgate4.test"),
				id: undefined,
				token: null,
				at: Date.now() + 5000,
			},
		},
	);

	drive();

	// No heal: the record stays at X, the ledger stays W→X. The anchor-less entry
	// converges nobody (it matches no record), so A keeps living at W with the arm
	// sitting — unlike the id-bearing return pin above, there is no convergence
	// through this entry.
	expect(storedUsers()[wUid]).toBeUndefined();
	expect(storedUsers()[xUid].token).toBe("mover-token");
	expect(storedRekeys()[wUid]).toMatchObject({to: xUid});
	expect(a.uid).toBe(wUid);
});

it("a foreign id-bearing return entry blocks nothing (TASK-204 review 6 — the decline test's other half)", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "mbgate5@example.test";
	// The gate must not over-block either: a postdating W→X entry naming a DIFFERENT
	// account (positive id mismatch — the fold-prune's own test) is not this account's
	// return, and the interleave heal proceeds. Green by design at HEAD (the round-5
	// anchor conjunct declined it too): this pins what the round-6 decline test keeps.
	const a = new Specialuser({
		serverurls: urls("x.mbgate5.test"),
		email,
		token: "mover-token",
		id: "same-id",
	});
	const xUid = a.uid;
	seed({[xUid]: chainRecord("x.mbgate5.test", email)});
	expect(a.adoptMovedInstanceUrls({...urls("w.mbgate5.test")})).toBe(true);
	const wUid = a.uid;
	seed(
		{[xUid]: chainRecord("x.mbgate5.test", email)},
		{
			[wUid]: {
				to: xUid,
				serverurls: urls("x.mbgate5.test"),
				id: "other-id",
				token: null,
				at: Date.now() + 5000,
			},
		},
	);

	drive();

	// The interleave heal fired: W holds the payload, X is gone, and the foreign
	// entry stays (the heal insert's compression declines it on the positive
	// mismatch).
	expect(storedUsers()[wUid].token).toBe("mover-token");
	expect(storedUsers()[xUid]).toBeUndefined();
	expect(storedRekeys()[wUid]).toMatchObject({to: xUid, id: "other-id"});
	expect(storedRekeys()[xUid]).toMatchObject({to: wUid, id: "same-id"});
	expect(a.uid).toBe(wUid);
});

it("the batch's lone move-back keeps the default rules: the reverse hop is deleted (TASK-204 review 4, nit 3 — caller level)", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "mback@example.test";
	// rekeyStoredUsers builds batchKeys as it inserts, so a batch of ONE move passes an
	// empty set: the move-back insert runs the DEFAULT rules and supersedes the
	// pre-existing reverse hop X→W — no 2-cycle. The ledger-level pin cannot discriminate
	// the round-2 shape: the old code ignored the unknown opt and ran the same defaults
	// here; only the caller's opt-out spelling differed (round 2 passed a boolean, which
	// exempted this insert and kept the cycle alive).
	const xUid = uid(email, "x.mback.test");
	const wUid = uid(email, "w.mback.test");
	seed(
		// The record sits at W but its urls re-resolve to X — the dev button's move-back.
		{[wUid]: chainRecord("x.mback.test", email)},
		{
			[xUid]: {
				to: wUid,
				serverurls: urls("w.mback.test"),
				id: "same-id",
				token: null,
				at: Date.now(),
			},
		},
	);
	const info = JSON.parse(localStorage.getItem("userinfos")!);
	rekeyStoredUsers(info);
	localStorage.setItem("userinfos", JSON.stringify(info));

	expect(Object.keys(storedRekeys())).toEqual([wUid]);
	expect(storedRekeys()[wUid]).toMatchObject({to: xUid, id: "same-id"});
});

it("equal-depth ties pick the lexicographically first matching member, not collection order (TASK-204 review 4, nit 5)", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "tiein@example.test";
	// The in-tree shape with BOTH old keys holding matching records: P and O are at equal
	// BFS depth from the sink, so the heal fires from one of them and the other's record
	// stays behind as the leftover duplicate. Which one must not depend on collection
	// order — the arms here insert P first (the in-tree fixture's O-first order picks O
	// on HEAD too and would not discriminate). Tie broken by key: O < P, so O heals and
	// P's record is the named leftover.
	const mover = new Specialuser({
		serverurls: urls("p.tiein.test"),
		email,
		token: "mover-token",
		id: "same-id",
	});
	const pUid = mover.uid;
	seed({[pUid]: chainRecord("p.tiein.test", email)});
	expect(mover.adoptMovedInstanceUrls({...urls("n.tiein.test")})).toBe(true);
	const nUid = uid(email, "n.tiein.test");
	expect(mover.adoptMovedInstanceUrls({...urls("o.tiein.test")})).toBe(true);
	const oUid = uid(email, "o.tiein.test");
	// The revisit: arming O→N deletes this instance's own N→O arm.
	expect(mover.adoptMovedInstanceUrls({...urls("n.tiein.test")})).toBe(true);
	expect(mover.uid).toBe(nUid);
	expect(mover.adoptMovedInstanceUrls({...urls("m.tiein.test")})).toBe(true);
	const mUid = mover.uid;

	// Stale bulk write: P AND O present (both anchor-matching), N/M absent, ledger erased.
	staleBulkWrite({
		[pUid]: chainRecord("p.tiein.test", email),
		[oUid]: chainRecord("o.tiein.test", email),
	});

	drive();

	// O healed (the key-order tie-break): O is gone, its entry names O→M, and P's record
	// is the leftover duplicate (the outcome is symmetric either way — one duplicate
	// remains — but it is always the same one).
	expect(storedUsers()[mUid].token).toBe("mover-token");
	expect(storedUsers()[oUid]).toBeUndefined();
	expect(storedUsers()[pUid]).toBeDefined();
	expect(storedRekeys()[oUid]).toMatchObject({to: mUid, id: "same-id"});
	expect(storedRekeys()[pUid]).toBeUndefined();
});

it("the outcome's logout answered 401 (the other tab already ended that token) probes nothing and routes once (D8)", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const go = vi.spyOn(pageNav, "go").mockImplementation(() => {});
	resetUnauthorizedNavForTests();
	const {key} = endedFixture("ended.unauth.test");
	const logouts = recordRequests(
		"https://ended.unauth.test/v9/auth/logout",
		() => new Response(null, {status: 401}),
	);
	const probes = recordRequests("https://ended.unauth.test/v9/users/@me");
	noteActiveAccount(key);

	drive();

	await vi.waitFor(() => expect(go).toHaveBeenCalledWith("/login"));
	await new Promise((resolve) => setTimeout(resolve, 20));
	expect(logouts).toHaveLength(1);
	expect(probes).toEqual([]);
	expect(go).toHaveBeenCalledTimes(1);
	resetUnauthorizedNavForTests();
});

it("a fresh login of the same account while the logout is out suppresses the route (D8: the route belongs to the session that ended)", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const go = vi.spyOn(pageNav, "go").mockImplementation(() => {});
	resetUnauthorizedNavForTests();
	const {key} = endedFixture("ended.relogin.test");
	let answer!: (response: Response) => void;
	const logouts = recordRequests(
		"https://ended.relogin.test/v9/auth/logout",
		() => new Promise<Response>((resolve) => (answer = resolve)),
	);
	noteActiveAccount(key);

	drive();
	await vi.waitFor(() => expect(logouts).toHaveLength(1));
	// The user signs the same account in again on this page: a new session registers at the uid.
	noteActiveAccount(key);
	answer(new Response(null, {status: 401}));
	await new Promise((resolve) => setTimeout(resolve, 20));

	expect(go).not.toHaveBeenCalled();
	resetUnauthorizedNavForTests();
});

it("an own key tombstoned behind a stale ledger entry still ends the instance (D8: checked before the entry lookup)", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	vi.spyOn(pageNav, "go").mockImplementation(() => {});
	resetUnauthorizedNavForTests();
	const host = "ended.staleentry.test";
	const {key, live} = endedFixture(host);
	const target = uid("staleentry@example.test", "elsewhere.staleentry.test");
	localStorage.setItem(
		"userinfos",
		JSON.stringify({
			currentuser: null,
			users: {},
			removals: {[key]: {at: 1}},
			rekeys: {
				[key]: {
					to: target,
					serverurls: urls("elsewhere.staleentry.test"),
					id: "ended-id",
					token: null,
					at: 1,
				},
			},
		}),
	);
	const logouts = recordRequests(`https://${host}/v9/auth/logout`);

	drive();

	expect(live.json.loggedin).toBe(false);
	await vi.waitFor(() => expect(logouts).toHaveLength(1));
});

it("a refused re-key window reads tombstones at its store key only: an old tombstone at the unlanded key leaves the account live (D8)", () => {
	const email = "rwin@example.test";
	const oldKey = uid(email, "a.rwin.test");
	const unlanded = uid(email, "b.rwin.test");
	const movedTo = uid(email, "c.rwin.test");
	const inst = new Specialuser({
		serverurls: urls("b.rwin.test"),
		email,
		token: "rwin-token",
		id: "rwin-id",
		loggedin: true,
	});
	inst.storeKeyUid = oldKey;
	const store = (removals: Record<string, unknown>) =>
		localStorage.setItem(
			"userinfos",
			JSON.stringify({
				currentuser: null,
				users: {
					[movedTo]: {serverurls: urls("c.rwin.test"), email, token: "rwin-token", id: "rwin-id"},
				},
				removals,
				rekeys: {
					[oldKey]: {
						to: movedTo,
						serverurls: urls("c.rwin.test"),
						id: "rwin-id",
						token: null,
						at: 2,
					},
				},
			}),
		);

	// The tombstone at the unlanded key predates this window: another tab moved the record on.
	store({[unlanded]: {at: 1}});
	expect(accountEndedElsewhere(inst)).toBe(false);
	// A removal at the window's store key is this account's removal.
	store({[oldKey]: {at: 3}});
	expect(accountEndedElsewhere(inst)).toBe(true);
});

it("the outcome ends every live instance sharing an own key, across a refused window: one logout, the route at the window's uid (D8)", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const go = vi.spyOn(pageNav, "go").mockImplementation(() => {});
	resetUnauthorizedNavForTests();
	const email = "grp@example.test";
	const oldKey = uid(email, "a.grp.test");
	const record = {email, token: "grp-token", id: "grp-id", loggedin: true};
	const windowed = new Specialuser({serverurls: urls("b.grp.test"), ...record});
	windowed.storeKeyUid = oldKey;
	const atOld = new Specialuser({serverurls: urls("a.grp.test"), ...record});
	localStorage.setItem(
		"userinfos",
		JSON.stringify({currentuser: null, users: {}, removals: {[oldKey]: {at: 1}}}),
	);
	const logouts = [
		recordRequests("https://a.grp.test/v9/auth/logout"),
		recordRequests("https://b.grp.test/v9/auth/logout"),
	];
	noteActiveAccount(windowed.uid);

	expect(atOld.tryUpdateLocal()).toBe(false);
	drive();

	expect(windowed.json.loggedin).toBe(false);
	await vi.waitFor(() => expect(go).toHaveBeenCalledWith("/login"));
	await new Promise((resolve) => setTimeout(resolve, 20));
	expect(logouts[0].length + logouts[1].length).toBe(1);
	resetUnauthorizedNavForTests();
});

it("this tab's own logout of a cookie account ends its same-tab twins too: no route from the outcome (D8)", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	vi.spyOn(console, "info").mockImplementation(() => {});
	const go = vi.spyOn(pageNav, "go").mockImplementation(() => {});
	resetUnauthorizedNavForTests();
	const email = "ckmark@example.test";
	const record = {serverurls: urls("ckmark.test"), email, auth_mode: "cookie", id: "ck-id"};
	const key = uid(email, "ckmark.test");
	seed({[key]: record});
	const remover = new Specialuser({...record, loggedin: true});
	const twin = new Specialuser({...record, loggedin: true});
	noteActiveAccount(key);

	await remover.remove();
	expect(twin.tryUpdateLocal()).toBe(false);
	await new Promise((resolve) => setTimeout(resolve, 20));

	expect(go).not.toHaveBeenCalled();
	resetUnauthorizedNavForTests();
});

it("the outcome for an ended account at B does not drag in a live refused-window instance A -> B (D8)", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const go = vi.spyOn(pageNav, "go").mockImplementation(() => {});
	resetUnauthorizedNavForTests();
	const email = "r21a@example.test";
	const keyA = uid(email, "a.r21a.test");
	const keyB = uid(email, "b.r21a.test");
	// Live instance X in a refused re-key window A -> B (live at users[A], active at B).
	const instX = new Specialuser({
		serverurls: urls("b.r21a.test"),
		email,
		token: "live-x-token",
		id: "x-id",
		loggedin: true,
	});
	instX.storeKeyUid = keyA;
	// Separate instance Y at B, logged out in another tab (users[B] absent, removals[B] set).
	const instY = new Specialuser({
		serverurls: urls("b.r21a.test"),
		email,
		token: "dead-y-token",
		id: "y-id",
		loggedin: true,
	});
	localStorage.setItem(
		"userinfos",
		JSON.stringify({
			currentuser: null,
			users: {[keyA]: {serverurls: urls("a.r21a.test"), email, token: "live-x-token", id: "x-id"}},
			removals: {[keyB]: {at: 1}},
		}),
	);
	const logouts = recordRequests("https://b.r21a.test/v9/auth/logout");
	noteActiveAccount(keyB, instX);

	drive();

	await vi.waitFor(() => expect(logouts).toHaveLength(1));
	await new Promise((resolve) => setTimeout(resolve, 20));
	expect(instY.json.loggedin).toBe(false);
	expect(logouts.map((r) => r.headers.get("Authorization"))).toEqual(["dead-y-token"]);
	// Live instX must not be touched, logged out, or routed away.
	expect(instX.json.loggedin).toBe(true);
	expect(go).not.toHaveBeenCalled();
	resetUnauthorizedNavForTests();
});

it("the outcome for an ended refused-window instance A -> B does not drag in a live instance at B or C -> B (D8)", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const go = vi.spyOn(pageNav, "go").mockImplementation(() => {});
	resetUnauthorizedNavForTests();
	const email = "r21b@example.test";
	const keyA = uid(email, "a.r21b.test");
	const keyB = uid(email, "b.r21b.test");
	const keyC = uid(email, "c.r21b.test");
	// Ended refused-window instance X (A -> B, users[A] absent, removals[A] set).
	const instX = new Specialuser({
		serverurls: urls("b.r21b.test"),
		email,
		token: "dead-x-token",
		id: "x-id",
		loggedin: true,
	});
	instX.storeKeyUid = keyA;
	// Live refused-window instance Y (C -> B, users[C] present).
	const instY = new Specialuser({
		serverurls: urls("b.r21b.test"),
		email,
		token: "live-y-token",
		id: "y-id",
		loggedin: true,
	});
	instY.storeKeyUid = keyC;
	localStorage.setItem(
		"userinfos",
		JSON.stringify({
			currentuser: null,
			users: {[keyC]: {serverurls: urls("c.r21b.test"), email, token: "live-y-token", id: "y-id"}},
			removals: {[keyA]: {at: 1}},
		}),
	);
	const logouts = recordRequests("https://b.r21b.test/v9/auth/logout");
	noteActiveAccount(keyB, instY);

	drive();

	await vi.waitFor(() => expect(logouts).toHaveLength(1));
	await new Promise((resolve) => setTimeout(resolve, 20));
	expect(instX.json.loggedin).toBe(false);
	expect(logouts.map((r) => r.headers.get("Authorization"))).toEqual(["dead-x-token"]);
	expect(instY.json.loggedin).toBe(true);
	expect(go).not.toHaveBeenCalled();
	resetUnauthorizedNavForTests();
});

it("the outcome for an ended instance at A does not drag in a same-storeKey window A -> B that is live at B (D8)", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const go = vi.spyOn(pageNav, "go").mockImplementation(() => {});
	resetUnauthorizedNavForTests();
	const email = "r21c@example.test";
	const keyA = uid(email, "a.r21c.test");
	const keyB = uid(email, "b.r21c.test");
	// inst1 at A sees users[A] absent + removals[A] -> ended.
	const inst1 = new Specialuser({
		serverurls: urls("a.r21c.test"),
		email,
		token: "dead-1-token",
		id: "id-1",
		loggedin: true,
	});
	// inst2 in window A -> B sees users[B] present -> live.
	const inst2 = new Specialuser({
		serverurls: urls("b.r21c.test"),
		email,
		token: "live-2-token",
		id: "id-2",
		loggedin: true,
	});
	inst2.storeKeyUid = keyA;
	localStorage.setItem(
		"userinfos",
		JSON.stringify({
			currentuser: null,
			users: {[keyB]: {serverurls: urls("b.r21c.test"), email, token: "live-2-token", id: "id-2"}},
			removals: {[keyA]: {at: 1}},
		}),
	);
	const logoutsA = recordRequests("https://a.r21c.test/v9/auth/logout");
	const logoutsB = recordRequests("https://b.r21c.test/v9/auth/logout");
	noteActiveAccount(keyB, inst2);

	drive();

	await vi.waitFor(() => expect(logoutsA).toHaveLength(1));
	await new Promise((resolve) => setTimeout(resolve, 20));
	expect(inst1.json.loggedin).toBe(false);
	expect(inst2.json.loggedin).toBe(true);
	expect(logoutsB).toEqual([]);
	expect(go).not.toHaveBeenCalled();
	resetUnauthorizedNavForTests();
});

it("remove() of a cookie instance at B does not pre-mark a live refused-window cookie instance A -> B (D8)", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const go = vi.spyOn(pageNav, "go").mockImplementation(() => {});
	resetUnauthorizedNavForTests();
	const email = "r24ck@example.test";
	const keyA = uid(email, "a.r24ck.test");
	const keyB = uid(email, "b.r24ck.test");
	const recA = {serverurls: urls("a.r24ck.test"), email, auth_mode: "cookie", id: "x-id"};
	const recB = {serverurls: urls("b.r24ck.test"), email, auth_mode: "cookie", id: "y-id"};
	seed({[keyA]: recA, [keyB]: recB});
	const instX = new Specialuser({
		serverurls: urls("b.r24ck.test"),
		email,
		auth_mode: "cookie",
		id: "x-id",
		loggedin: true,
	});
	instX.storeKeyUid = keyA;
	const instY = new Specialuser({...recB, loggedin: true});

	// Removing Y at B must not pre-mark live instX (whose store key is A).
	await instY.remove();

	// Later, another tab logs X out at A: instX must still take the ended-elsewhere outcome.
	localStorage.setItem(
		"userinfos",
		JSON.stringify({currentuser: null, users: {}, removals: {[keyA]: {at: 2}, [keyB]: {at: 1}}}),
	);
	noteActiveAccount(keyB);
	drive();

	expect(instX.json.loggedin).toBe(false);
	await vi.waitFor(() => expect(go).toHaveBeenCalledWith("/login"));
	resetUnauthorizedNavForTests();
});

it("remove() with a null token does not pre-mark an unrelated non-cookie instance holding token: null (D8)", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const go = vi.spyOn(pageNav, "go").mockImplementation(() => {});
	resetUnauthorizedNavForTests();
	const email = "r24null@example.test";
	const keyA = uid(email, "a.r24null.test");
	const keyB = uid(email, "b.r24null.test");
	// A moved to B; remover at B is a cookie account (token: null), while a stale non-cookie
	// instance at A also happens to hold token: null.
	seed(
		{
			[keyB]: {
				serverurls: urls("b.r24null.test"),
				email,
				auth_mode: "cookie",
				token: null,
				id: "id",
			},
		},
		{
			[keyA]: {
				to: keyB,
				serverurls: urls("b.r24null.test"),
				id: "id",
				token: null,
				at: 1,
			},
		},
	);
	const remover = new Specialuser({
		serverurls: urls("b.r24null.test"),
		email,
		auth_mode: "cookie",
		token: null,
		id: "id",
		loggedin: true,
	});
	const staleNonCookie = new Specialuser({
		serverurls: urls("a.r24null.test"),
		email,
		token: null,
		id: "id",
		loggedin: true,
	});

	await remover.remove();
	noteActiveAccount(keyA);
	drive();

	// Not pre-marked via endedTokens.has(null): the outcome runs and ends staleNonCookie.
	expect(staleNonCookie.json.loggedin).toBe(false);
	await vi.waitFor(() => expect(go).toHaveBeenCalledWith("/login"));
	resetUnauthorizedNavForTests();
});

it("an already-ended instance is skipped by convergeOnForeignMove so a mid-flight re-login+move cannot cancel its /login route (D8)", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const go = vi.spyOn(pageNav, "go").mockImplementation(() => {});
	resetUnauthorizedNavForTests();
	const email = "r25move@example.test";
	const keyA = uid(email, "a.r25move.test");
	const keyB = uid(email, "b.r25move.test");
	const inst = new Specialuser({
		serverurls: urls("a.r25move.test"),
		email,
		token: "dead-token",
		id: "same-id",
		loggedin: true,
	});
	localStorage.setItem(
		"userinfos",
		JSON.stringify({currentuser: null, users: {}, removals: {[keyA]: {at: 1}}}),
	);
	let answerLogout!: (response: Response) => void;
	const logouts = recordRequests(
		"https://a.r25move.test/v9/auth/logout",
		() => new Promise<Response>((resolve) => (answerLogout = resolve)),
	);
	noteActiveAccount(keyA);

	drive();
	await vi.waitFor(() => expect(logouts).toHaveLength(1));

	// While /auth/logout is in flight, another tab re-logs in at A and moves A -> B.
	seed(
		{[keyB]: {serverurls: urls("b.r25move.test"), email, token: "fresh-token", id: "same-id"}},
		{
			[keyA]: {
				to: keyB,
				serverurls: urls("b.r25move.test"),
				id: "same-id",
				token: null,
				at: 2,
			},
		},
	);
	drive();

	answerLogout(new Response(null, {status: 204}));
	await vi.waitFor(() => expect(go).toHaveBeenCalledWith("/login"));
	expect(inst.uid).toBe(keyA);
	resetUnauthorizedNavForTests();
});

it("an already-ended instance refuses adoptMovedInstanceUrls even after another tab re-logs in at its old key (D8)", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	vi.spyOn(pageNav, "go").mockImplementation(() => {});
	resetUnauthorizedNavForTests();
	const email = "r25adopt@example.test";
	const keyA = uid(email, "a.r25adopt.test");
	const keyB = uid(email, "b.r25adopt.test");
	const inst = new Specialuser({
		serverurls: urls("a.r25adopt.test"),
		email,
		token: "dead-token",
		id: "same-id",
		loggedin: true,
	});
	localStorage.setItem(
		"userinfos",
		JSON.stringify({currentuser: null, users: {}, removals: {[keyA]: {at: 1}}}),
	);
	recordRequests("https://a.r25adopt.test/v9/auth/logout");

	drive();
	expect(inst.json.loggedin).toBe(false);

	// Another tab re-logs in at A, clearing removals[A].
	seed({[keyA]: {serverurls: urls("a.r25adopt.test"), email, token: "fresh-token", id: "same-id"}});

	expect(inst.adoptMovedInstanceUrls(urls("b.r25adopt.test"))).toBe(false);
	expect(inst.uid).toBe(keyA);
	expect(storedUsers()[keyB]).toBeUndefined();
	expect(storedUsers()[keyA].token).toBe("fresh-token");
	resetUnauthorizedNavForTests();
});

it("a converged chain with final target occupied stays armed despite a mismatching old key and stale target tombstone (D8 item 6.1)", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "d861@example.test";
	const {oldUid, mUid} = armChainFixture(email);
	// Final target M is occupied alongside a mismatching record at O and a stale tombstone at M:
	// 6.1 runs first, so the occupied target outranks both the tombstone (6.2) and the mismatch (6.4).
	localStorage.setItem(
		"userinfos",
		JSON.stringify({
			currentuser: mUid,
			users: {
				[mUid]: chainRecord("m.d861.test", email),
				[oldUid]: {...chainRecord("old.d861.test", email), id: "stranger-id"},
			},
			removals: {[mUid]: {at: 1}},
		}),
	);
	const bytes = localStorage.getItem("userinfos");
	drive();
	expect(localStorage.getItem("userinfos")).toBe(bytes);

	// Still armed: a subsequent genuine interleave heals composed O → M.
	staleBulkWrite({[oldUid]: chainRecord("old.d861.test", email)});
	drive();
	expect(storedUsers()[mUid].token).toBe("mover-token");
	expect(storedUsers()[oldUid]).toBeUndefined();
	expect(storedRekeys()[oldUid]).toMatchObject({to: mUid, id: "same-id"});
});

it("a matching stale re-add at an old key does not heal onto a tombstoned final target and spends whole (D8 item 6.2)", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "d862@example.test";
	const {oldUid, mUid} = armChainFixture(email);
	// Matching stale re-add at O while final target M is absent and tombstoned: 6.2 outranks
	// the heal branch (6.3), refuses to resurrect, and spends the whole component.
	localStorage.setItem(
		"userinfos",
		JSON.stringify({
			currentuser: null,
			users: {[oldUid]: chainRecord("old.d862.test", email)},
			removals: {[mUid]: {at: 1}},
		}),
	);
	const bytes = localStorage.getItem("userinfos");
	drive();
	expect(localStorage.getItem("userinfos")).toBe(bytes);
	expect(storedUsers()[mUid]).toBeUndefined();

	// Prove the chain was spent whole: even if a later stale write drops the tombstone and
	// keeps the matching O record, nothing heals onto M.
	staleBulkWrite({[oldUid]: chainRecord("old.d862.test", email)});
	const afterClear = localStorage.getItem("userinfos");
	drive();
	expect(localStorage.getItem("userinfos")).toBe(afterClear);
	expect(storedUsers()[mUid]).toBeUndefined();
});

it("positive move evidence at one hop outranks a mismatching record at another hop and heals composed (D8 item 6.3)", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "d863@example.test";
	const {oldUid, nUid, mUid} = armChainFixture(email);
	// O holds a mismatching record while N holds the mover's matching record: 6.3 runs before
	// 6.4, so positive evidence at N heals composed N → M and leaves stranger O untouched.
	staleBulkWrite({
		[oldUid]: {...chainRecord("old.d863.test", email), id: "stranger-id"},
		[nUid]: chainRecord("n.d863.test", email),
	});
	drive();
	expect(storedUsers()[mUid].token).toBe("mover-token");
	expect(storedUsers()[nUid]).toBeUndefined();
	expect(storedUsers()[oldUid].id).toBe("stranger-id");
	expect(storedRekeys()[nUid]).toMatchObject({to: mUid, id: "same-id"});
});

it("healInterleavedMove's uid bail spends every key in the component, not just oldUid (PR #263 low)", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});
	const email = "uidbail@example.test";
	const {mover, oldUid, nUid, mUid} = armChainFixture(email);
	// mover.uid is mUid, so calling healInterleavedMove aimed at nUid triggers the uid bail
	// with the full component [oldUid, nUid]. Every arm in the component must be spent.
	expect(
		mover.healInterleavedMove(oldUid, nUid, {id: "same-id", token: null}, 0, [oldUid, nUid]),
	).toBe(false);

	// If only oldUid had been spent, nUid → mUid would remain armed and heal here.
	staleBulkWrite({[nUid]: chainRecord("n.uidbail.test", email)});
	const bytes = localStorage.getItem("userinfos");
	drive();
	expect(localStorage.getItem("userinfos")).toBe(bytes);
	expect(storedUsers()[mUid]).toBeUndefined();
});
