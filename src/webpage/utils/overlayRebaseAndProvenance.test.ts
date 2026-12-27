import {afterEach, beforeEach, expect, it, vi} from "vitest";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("../localuser");
const {adduser, getBulkUsers, readStoredAccounts, Specialuser} = await import("./utils.js");
const {
	ACCOUNT_HANDOFF_KEY,
	carryAccountsAcrossNavigation,
	loadAccountHandoff,
	readItem,
	resetSettingOverlayForTests,
	saveAccounts,
	writeAccounts,
} = await import("./storage/settingOverlay.js");
const {rebaseAccountsOverlay} = await import("./storage/accountsRebase.js");

const quota = () => new DOMException("The quota has been exceeded.", "QuotaExceededError");

function urls(host: string) {
	const base = `https://${host}`;
	return {
		api: `${base}/api/v9`,
		cdn: `${base}/cdn`,
		gateway: `wss://${host}/gateway`,
		wellknown: base,
	};
}

function accountRecord(
	email: string,
	host: string,
	token: string,
	extra?: Record<string, unknown>,
) {
	return {
		serverurls: urls(host),
		email,
		token,
		loggedin: true,
		...extra,
	};
}

function stubLocalStorageQuota(shouldRefuse: () => boolean) {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const realSetItem = Storage.prototype.setItem;
	return vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (
		this: Storage,
		key: string,
		value: string,
	) {
		if (this === localStorage && key === "userinfos" && shouldRefuse()) throw quota();
		return realSetItem.call(this, key, value);
	});
}

const initialUserinfos = localStorage.getItem("userinfos");

function reset() {
	vi.restoreAllMocks();
	if (initialUserinfos !== null) localStorage.setItem("userinfos", initialUserinfos);
	else localStorage.removeItem("userinfos");
	sessionStorage.removeItem(ACCOUNT_HANDOFF_KEY);
	sessionStorage.removeItem("currentuser");
	resetSettingOverlayForTests();
}

beforeEach(reset);
afterEach(reset);

// ---------------------------------------------------------------------------
// TASK-223: Refusal-overlay staleness (3-way rebase against fresh raw store)
// ---------------------------------------------------------------------------

it("TASK-223: a quota-refused tab sees foreign removals, tombstones and logins and preserves them when its next write lands", () => {
	const u1 = new Specialuser(accountRecord("u1@rebase.test", "a.rebase.test", "tok-1", {id: "1"}));
	const u2 = new Specialuser(accountRecord("u2@rebase.test", "a.rebase.test", "tok-2", {id: "2"}));
	const u3 = new Specialuser(accountRecord("u3@rebase.test", "a.rebase.test", "tok-3", {id: "3"}));

	const u1Base = JSON.parse(JSON.stringify(u1.toJSON()));
	localStorage.setItem(
		"userinfos",
		JSON.stringify({
			currentuser: u1.uid,
			users: {[u1.uid]: u1Base, [u2.uid]: u2.toJSON()},
		}),
	);

	// Tab A's save hits quota -> enters refusal overlay with u1's local username change.
	let full = true;
	stubLocalStorageQuota(() => full);
	u1.username = "TabAEdited";
	expect(readStoredAccounts()?.users[u1.uid].username).toBe("TabAEdited");

	// Meanwhile Tab B logs out u2 (deleting u2 + recording a tombstone) and logs in u3.
	const foreignPending = {api: "https://old.cookie.test/api/v9", attempts: 0, since: 1000};
	const foreignWrite = {
		currentuser: u3.uid,
		users: {[u1.uid]: u1Base, [u3.uid]: u3.toJSON()},
		removals: {[u2.uid]: {at: 1000}},
		pendingLogouts: {"old.cookie.test": foreignPending},
	};
	full = false;
	localStorage.setItem("userinfos", JSON.stringify(foreignWrite));

	// Tab A's read rebases on the fresh raw store: sees u2 removed, tombstone present, u3 present,
	// pendingLogout present, AND keeps its own untouched-by-Tab-B edit to u1.
	const rebased = readStoredAccounts()!;
	expect(rebased.users[u2.uid]).toBeUndefined();
	expect((rebased.removals as Record<string, unknown>)?.[u2.uid]).toEqual({at: 1000});
	expect(rebased.users[u3.uid]?.token).toBe("tok-3");
	expect(rebased.pendingLogouts?.["old.cookie.test"]).toEqual(foreignPending);
	expect(rebased.users[u1.uid]?.username).toBe("TabAEdited");

	// Quota frees up and Tab A lands a save: none of Tab B's writes are reverted.
	u1.status = "dnd";
	const landed = JSON.parse(localStorage.getItem("userinfos")!);
	expect(landed.users[u2.uid]).toBeUndefined();
	expect(landed.removals?.[u2.uid]).toEqual({at: 1000});
	expect(landed.users[u3.uid]?.token).toBe("tok-3");
	expect(landed.pendingLogouts?.["old.cookie.test"]).toEqual(foreignPending);
	expect(landed.users[u1.uid]?.username).toBe("TabAEdited");
	expect(landed.users[u1.uid]?.status).toBe("dnd");
});

it("TASK-223: a quota-refused tab sees a foreign logout of its own account and refuses to resurrect it", () => {
	vi.spyOn(console, "info").mockImplementation(() => {});
	const u1 = new Specialuser(
		accountRecord("self@rebase.test", "a.rebase.test", "tok-1", {id: "1"}),
	);
	localStorage.setItem(
		"userinfos",
		JSON.stringify({currentuser: u1.uid, users: {[u1.uid]: u1.toJSON()}}),
	);

	let full = true;
	stubLocalStorageQuota(() => full);
	u1.username = "EditedBeforeLogout";

	// Tab B logs out u1 (deletes record + writes tombstone).
	full = false;
	localStorage.setItem(
		"userinfos",
		JSON.stringify({currentuser: null, users: {}, removals: {[u1.uid]: {at: 2000}}}),
	);

	// Tab A must NOT hide the foreign removal behind its overlay or resurrect u1 on save.
	const rebased = readStoredAccounts()!;
	expect(rebased.users[u1.uid]).toBeUndefined();
	expect((rebased.removals as Record<string, unknown>)?.[u1.uid]).toEqual({at: 2000});

	expect(u1.tryUpdateLocal()).toBe(false);
	const after = JSON.parse(localStorage.getItem("userinfos")!);
	expect(after.users[u1.uid]).toBeUndefined();
	expect(after.removals?.[u1.uid]).toEqual({at: 2000});
});

it("TASK-223: a quota-refused adoption is dropped when another tab logs out the original key", () => {
	vi.spyOn(console, "info").mockImplementation(() => {});
	const email = "moved@rebase.test";
	const inst = new Specialuser(accountRecord(email, "old.rebase.test", "tok-1", {id: "1"}));
	const oldUid = inst.uid;
	localStorage.setItem(
		"userinfos",
		JSON.stringify({currentuser: oldUid, users: {[oldUid]: inst.toJSON()}}),
	);

	let full = true;
	stubLocalStorageQuota(() => full);
	// Adoption to new.rebase.test is refused -> overlay holds new key + rekeys[oldUid], raw holds oldUid.
	expect(inst.adoptMovedInstanceUrls(urls("new.rebase.test"))).toBe(false);
	const newUid = inst.uid;
	expect(newUid).not.toBe(oldUid);

	// Tab B logs out oldUid in raw storage.
	full = false;
	localStorage.setItem(
		"userinfos",
		JSON.stringify({currentuser: null, users: {}, removals: {[oldUid]: {at: 3000}}}),
	);

	// Rebase must NOT resurrect the logged-out account at newUid.
	const rebased = readStoredAccounts()!;
	expect(rebased.users[oldUid]).toBeUndefined();
	expect(rebased.users[newUid]).toBeUndefined();
	expect((rebased.removals as Record<string, unknown>)?.[oldUid]).toEqual({at: 3000});

	expect(inst.tryUpdateLocal()).toBe(false);
	const after = JSON.parse(localStorage.getItem("userinfos")!);
	expect(after.users[newUid]).toBeUndefined();
	expect(after.users[oldUid]).toBeUndefined();
});

it("TASK-223: a session-only account added on a full store survives a foreign login in another tab", () => {
	const u1 = new Specialuser(
		accountRecord("base@rebase.test", "a.rebase.test", "tok-1", {id: "1"}),
	);
	localStorage.setItem(
		"userinfos",
		JSON.stringify({currentuser: u1.uid, users: {[u1.uid]: u1.toJSON()}}),
	);

	let full = true;
	stubLocalStorageQuota(() => full);
	const sess = adduser(accountRecord("sess@rebase.test", "a.rebase.test", "tok-sess", {id: "2"}));
	carryAccountsAcrossNavigation();
	loadAccountHandoff();

	// Tab B logs in u3 into localStorage.
	const u3 = new Specialuser(accountRecord("u3@rebase.test", "a.rebase.test", "tok-3", {id: "3"}));
	full = false;
	localStorage.setItem(
		"userinfos",
		JSON.stringify({
			currentuser: u3.uid,
			users: {[u1.uid]: u1.toJSON(), [u3.uid]: u3.toJSON()},
		}),
	);

	const rebased = readStoredAccounts()!;
	expect(rebased.users[sess.uid]?.token).toBe("tok-sess");
	expect(rebased.users[u3.uid]?.token).toBe("tok-3");

	// When Tab A lands a write, both sess and u3 persist.
	sess.username = "SessionAlice";
	const landed = JSON.parse(localStorage.getItem("userinfos")!);
	expect(landed.users[sess.uid]?.username).toBe("SessionAlice");
	expect(landed.users[u3.uid]?.token).toBe("tok-3");
});

it("TASK-223: direct writeAccounts rebases when localStorage changed underneath an active overlay", () => {
	const u1 = accountRecord("u1@direct.test", "a.direct.test", "tok-1", {id: "1"});
	const u2 = accountRecord("u2@direct.test", "a.direct.test", "tok-2", {id: "2"});
	const u1Uid = "u1@direct.testhttps://a.direct.test";
	const u2Uid = "u2@direct.testhttps://a.direct.test";
	localStorage.setItem("userinfos", JSON.stringify({currentuser: u1Uid, users: {[u1Uid]: u1}}));

	let full = true;
	stubLocalStorageQuota(() => full);
	const refusedBlob = JSON.stringify({
		currentuser: u1Uid,
		users: {[u1Uid]: {...u1, username: "RefusedEdit"}},
	});
	expect(() => writeAccounts(refusedBlob)).toThrow(DOMException);

	// Foreign tab adds u2.
	full = false;
	localStorage.setItem(
		"userinfos",
		JSON.stringify({currentuser: u2Uid, users: {[u1Uid]: u1, [u2Uid]: u2}}),
	);

	// Direct writeAccounts with a pre-foreign snapshot still preserves u2.
	const staleNextWrite = JSON.stringify({
		currentuser: u1Uid,
		users: {[u1Uid]: {...u1, username: "LandedEdit"}},
	});
	writeAccounts(staleNextWrite);

	const landed = JSON.parse(localStorage.getItem("userinfos")!);
	expect(landed.users[u1Uid]?.username).toBe("LandedEdit");
	expect(landed.users[u2Uid]?.token).toBe("tok-2");
});

it("TASK-223: a foreign site-data wipe drops the stale overlay instead of resurrecting accounts", () => {
	const u1 = new Specialuser(
		accountRecord("wipe@rebase.test", "a.rebase.test", "tok-1", {id: "1"}),
	);
	localStorage.setItem(
		"userinfos",
		JSON.stringify({currentuser: u1.uid, users: {[u1.uid]: u1.toJSON()}}),
	);

	let full = true;
	stubLocalStorageQuota(() => full);
	u1.username = "BeforeWipe";
	expect(readItem("userinfos")).not.toBeNull();

	// Another tab clears site data.
	full = false;
	localStorage.removeItem("userinfos");

	expect(readItem("userinfos")).toBeNull();
	expect(readStoredAccounts()).toBeNull();
});

// ---------------------------------------------------------------------------
// TASK-224: Stale tab's save must not overwrite a re-login of the same uid
// ---------------------------------------------------------------------------

it("TASK-224: stale tab's save does not overwrite a logout + re-login of the same uid", async () => {
	vi.spyOn(console, "info").mockImplementation(() => {});
	localStorage.setItem("userinfos", JSON.stringify({currentuser: null, users: {}}));

	// Tab B boots from login 1.
	const login1 = adduser(
		accountRecord("alice@relogin.test", "chat.test", "dead-token-1", {id: "42"}),
	);
	const staleTabB = getBulkUsers().users[login1.uid] as InstanceType<typeof Specialuser>;

	// Tab A logs out login 1 and logs back in at the exact same uid (login 2).
	await login1.remove();
	adduser(accountRecord("alice@relogin.test", "chat.test", "fresh-token-2", {id: "42"}));

	// Stale Tab B saves status, username, and localuserStore with its dead token.
	staleTabB.status = "idle";
	staleTabB.username = "StaleAlice";
	staleTabB.localuserStore.guilds = {g1: {last: "999"}};

	const stored = JSON.parse(localStorage.getItem("userinfos")!).users[login1.uid];
	expect(stored.token).toBe("fresh-token-2");
	expect(stored.status).toBeUndefined();
	expect(stored.username).toBeUndefined();
	expect(stored.localuserStore?.guilds).toBeUndefined();
});

it("TASK-224: pre-upgrade stale tab (without login_gen) cannot overwrite a newer adduser re-login", () => {
	vi.spyOn(console, "info").mockImplementation(() => {});
	const preUpgrade = new Specialuser(
		accountRecord("legacy@relogin.test", "chat.test", "legacy-dead-token", {id: "77"}),
	);
	localStorage.setItem(
		"userinfos",
		JSON.stringify({currentuser: preUpgrade.uid, users: {[preUpgrade.uid]: preUpgrade.toJSON()}}),
	);

	// Tab A re-logs in directly via adduser (mints login_gen).
	adduser(accountRecord("legacy@relogin.test", "chat.test", "fresh-token", {id: "77"}));

	expect(preUpgrade.tryUpdateLocal()).toBe(false);
	const stored = JSON.parse(localStorage.getItem("userinfos")!).users[preUpgrade.uid];
	expect(stored.token).toBe("fresh-token");
});

it("TASK-224: same-session sibling tab READY token rotation is still allowed", () => {
	localStorage.setItem("userinfos", JSON.stringify({currentuser: null, users: {}}));
	const login1 = adduser(accountRecord("sib@relogin.test", "chat.test", "tok-v1", {id: "55"}));
	const tabA = getBulkUsers().users[login1.uid] as InstanceType<typeof Specialuser>;
	const tabB = getBulkUsers().users[login1.uid] as InstanceType<typeof Specialuser>;

	// Tab A rotates token on READY (same login_gen).
	tabA.token = "tok-v2";
	tabA.json.token = "tok-v2";
	expect(tabA.tryUpdateLocal()).toBe(true);
	expect(JSON.parse(localStorage.getItem("userinfos")!).users[login1.uid].token).toBe("tok-v2");

	// Tab B (same session) rotates to tok-v3 and saves: allowed because login_gen matches.
	tabB.token = "tok-v3";
	tabB.json.token = "tok-v3";
	expect(tabB.tryUpdateLocal()).toBe(true);
	expect(JSON.parse(localStorage.getItem("userinfos")!).users[login1.uid].token).toBe("tok-v3");
});

it("TASK-224: stale header tab cannot overwrite a cookie-mode re-login of the same uid", async () => {
	vi.spyOn(console, "info").mockImplementation(() => {});
	localStorage.setItem("userinfos", JSON.stringify({currentuser: null, users: {}}));

	const headerLogin = adduser(
		accountRecord("cookie@relogin.test", "chat.test", "dead-header-tok", {id: "88"}),
	);
	const staleHeaderTab = getBulkUsers().users[headerLogin.uid] as InstanceType<typeof Specialuser>;

	await headerLogin.remove();
	adduser({
		serverurls: urls("chat.test"),
		email: "cookie@relogin.test",
		auth_mode: "cookie",
		id: "88",
	});

	expect(staleHeaderTab.tryUpdateLocal()).toBe(false);
	const stored = JSON.parse(localStorage.getItem("userinfos")!).users[headerLogin.uid];
	expect(stored.auth_mode).toBe("cookie");
	expect(stored.token).toBeUndefined();
});

it("TASK-224: stale tab's adoptMovedInstanceUrls refuses when its key was superseded by a newer login", async () => {
	vi.spyOn(console, "warn").mockImplementation(() => {});
	vi.spyOn(console, "info").mockImplementation(() => {});
	localStorage.setItem("userinfos", JSON.stringify({currentuser: null, users: {}}));

	const login1 = adduser(
		accountRecord("move@relogin.test", "old.move.test", "dead-tok-1", {id: "99"}),
	);
	const staleTab = getBulkUsers().users[login1.uid] as InstanceType<typeof Specialuser>;

	await login1.remove();
	adduser(accountRecord("move@relogin.test", "old.move.test", "fresh-tok-2", {id: "99"}));

	expect(staleTab.adoptMovedInstanceUrls(urls("new.move.test"))).toBe(false);
	const stored = JSON.parse(localStorage.getItem("userinfos")!);
	expect(stored.users[login1.uid]?.token).toBe("fresh-tok-2");
	expect(stored.users["move@relogin.testhttps://new.move.test"]).toBeUndefined();
});

it("TASK-224: D2 ledger convergence onto a target holding a newer login_gen refuses without re-adding the stale old key", () => {
	vi.spyOn(console, "warn").mockImplementation(() => {});
	vi.spyOn(console, "info").mockImplementation(() => {});
	localStorage.setItem("userinfos", JSON.stringify({currentuser: null, users: {}}));

	const login1 = adduser(
		accountRecord("ledger@relogin.test", "old.ledger.test", "dead-tok-1", {id: "101"}),
	);
	const oldUid = login1.uid;
	const staleTab = getBulkUsers().users[oldUid] as InstanceType<typeof Specialuser>;

	// Tab A moves old -> new (writing rekeys[oldUid]), then re-logs in at new with a fresh login_gen.
	expect(login1.adoptMovedInstanceUrls(urls("new.ledger.test"))).toBe(true);
	const newUid = login1.uid;
	adduser(accountRecord("ledger@relogin.test", "new.ledger.test", "fresh-tok-2", {id: "101"}));

	// Stale tab still at oldUid attempts to save: must NOT overwrite newUid AND must NOT re-add oldUid.
	expect(staleTab.tryUpdateLocal()).toBe(false);
	const stored = JSON.parse(localStorage.getItem("userinfos")!);
	expect(stored.users[newUid]?.token).toBe("fresh-tok-2");
	expect(stored.users[oldUid]).toBeUndefined();
});

it("TASK-223: saveFieldsQuietly advances overlay base so in-memory localuserStore survives a foreign login", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const u1 = new Specialuser(
		accountRecord("partial@rebase.test", "a.rebase.test", "tok-1", {id: "1"}),
	);
	const u1Base = JSON.parse(JSON.stringify(u1.toJSON()));
	localStorage.setItem(
		"userinfos",
		JSON.stringify({currentuser: u1.uid, users: {[u1.uid]: u1Base}}),
	);

	// Near-full store: refuses writes carrying the large localuserStore growth, accepts smaller
	// partial-fields saves (saveFieldsQuietly).
	const realSetItem = Storage.prototype.setItem;
	const huge = "HUGE".padEnd(10_000, "x");
	vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
		if (this === localStorage && key === "userinfos" && value.includes("HUGE")) {
			throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
		}
		return realSetItem.call(this, key, value);
	});

	u1.json.localuserStore = {big: huge};
	u1.token = "tok-2";
	u1.json.token = "tok-2";
	expect(u1.tryUpdateLocal()).toBe(false);
	// Partial write landed tok-2 directly in localStorage without `big`; overlay holds `big`.
	expect(JSON.parse(localStorage.getItem("userinfos")!).users[u1.uid].token).toBe("tok-2");
	expect(readStoredAccounts()?.users[u1.uid].localuserStore).toEqual({big: huge});

	// Meanwhile Tab B logs in u2 (leaving u1 at tok-2 in localStorage).
	const u2 = new Specialuser(accountRecord("u2@rebase.test", "a.rebase.test", "tok-u2", {id: "2"}));
	const rawNow = JSON.parse(localStorage.getItem("userinfos")!);
	rawNow.users[u2.uid] = u2.toJSON();
	localStorage.setItem("userinfos", JSON.stringify(rawNow));

	// Rebase must preserve BOTH u1's in-memory localuserStore AND Tab B's u2.
	const rebased = readStoredAccounts()!;
	expect(rebased.users[u2.uid]?.token).toBe("tok-u2");
	expect(rebased.users[u1.uid]?.token).toBe("tok-2");
	expect(rebased.users[u1.uid]?.localuserStore).toEqual({big: huge});
});

it("TASK-224: near-full store partial fallback (saveFieldsQuietly) never overwrites a newer login_gen", async () => {
	vi.spyOn(console, "info").mockImplementation(() => {});
	vi.spyOn(console, "error").mockImplementation(() => {});
	localStorage.setItem("userinfos", JSON.stringify({currentuser: null, users: {}}));

	const login1 = adduser(
		accountRecord("quiet@relogin.test", "chat.test", "dead-tok-1", {id: "102"}),
	);
	const staleTab = getBulkUsers().users[login1.uid] as InstanceType<typeof Specialuser>;

	// Tab A logs out and re-logs in at the same uid with a fresh login_gen.
	await login1.remove();
	adduser(accountRecord("quiet@relogin.test", "chat.test", "fresh-tok-2", {id: "102"}));

	// Even when the store rejects large full saves, staleTab's tryUpdateLocal refuses via
	// SESSION_SUPERSEDED and never runs saveFieldsQuietly to overwrite fresh-tok-2.
	const realSetItem = Storage.prototype.setItem;
	vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
		if (this === localStorage && key === "userinfos" && value.includes("BIG")) {
			throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
		}
		return realSetItem.call(this, key, value);
	});
	staleTab.json.localuserStore = {pad: "BIG".padEnd(10_000, "x")};
	expect(staleTab.tryUpdateLocal()).toBe(false);
	expect(JSON.parse(localStorage.getItem("userinfos")!).users[login1.uid].token).toBe(
		"fresh-tok-2",
	);
});

it("TASK-224 (M1): saveFieldsQuietly's own guard refuses to overwrite a newer login written concurrently", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	localStorage.setItem("userinfos", JSON.stringify({currentuser: null, users: {}}));

	const login1 = adduser(
		accountRecord("race@relogin.test", "chat.test", "dead-tok-1", {id: "103"}),
	);
	const uid = login1.uid;
	// Construct a newer login blob ahead of time, then restore login1 so updateLocal's read sees login1.
	const login2 = adduser(
		accountRecord("race@relogin.test", "chat.test", "concurrent-fresh", {id: "103"}),
	);
	const freshBlob = localStorage.getItem("userinfos")!;
	localStorage.setItem(
		"userinfos",
		JSON.stringify({currentuser: uid, users: {[uid]: login1.toJSON()}}),
	);

	const realSetItem = Storage.prototype.setItem;
	let firstWrite = true;
	vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
		if (this === localStorage && key === "userinfos" && firstWrite) {
			firstWrite = false;
			// Simulate another tab landing login2 right as our full write hits quota.
			realSetItem.call(this, key, freshBlob);
			throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
		}
		return realSetItem.call(this, key, value);
	});

	login1.username = "StaleWrite";
	// saveFieldsQuietly must see login2's newer login_gen in raw localStorage and leave it untouched.
	const stored = JSON.parse(localStorage.getItem("userinfos")!).users[uid];
	expect(stored.token).toBe("concurrent-fresh");
	expect(stored.login_gen).toBe(login2.json.login_gen);
	expect(stored.username).toBeUndefined();
});

it("TASK-223 / TASK-224 (H1): fresh session-only re-login in overlay beats a stale tab's field save", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	localStorage.setItem("userinfos", JSON.stringify({currentuser: null, users: {}}));
	const oldLogin = adduser(accountRecord("h1@rebase.test", "a.rebase.test", "dead-tok", {id: "1"}));
	const uid = oldLogin.uid;
	const staleSnapshot = JSON.parse(JSON.stringify(oldLogin.toJSON()));

	// Store fills up; user re-logs in (session-only overlay holds fresh login_gen + fresh-tok).
	let full = true;
	stubLocalStorageQuota(() => full);
	const freshLogin = adduser(
		accountRecord("h1@rebase.test", "a.rebase.test", "fresh-tok", {id: "1"}),
	);

	// Stale tab with the old login_gen saves a status update into localStorage.
	full = false;
	localStorage.setItem(
		"userinfos",
		JSON.stringify({
			currentuser: uid,
			users: {[uid]: {...staleSnapshot, status: "idle"}},
		}),
	);

	const rebased = readStoredAccounts()!;
	expect(rebased.users[uid]?.token).toBe("fresh-tok");
	expect(rebased.users[uid]?.login_gen).toBe(freshLogin.json.login_gen);
});

it("TASK-223 (H2): refused local logout + tombstone beats a stale tab's field update, but loses to a newer foreign re-login", async () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	localStorage.setItem("userinfos", JSON.stringify({currentuser: null, users: {}}));
	const u = adduser(accountRecord("h2@rebase.test", "a.rebase.test", "tok-1", {id: "2"}));
	const uid = u.uid;
	const oldSnapshot = JSON.parse(JSON.stringify(u.toJSON()));

	// Store fills up; user logs out u (refused -> overlay holds deletion + tombstone).
	let full = true;
	stubLocalStorageQuota(() => full);
	await u.remove();
	expect(readStoredAccounts()?.users[uid]).toBeUndefined();

	// Stale tab writes a status update on the same old login_gen into localStorage.
	full = false;
	localStorage.setItem(
		"userinfos",
		JSON.stringify({
			currentuser: uid,
			users: {[uid]: {...oldSnapshot, status: "dnd"}},
		}),
	);

	// Local logout must win over a stale field update: u stays gone and tombstoned.
	const afterStale = readStoredAccounts()!;
	expect(afterStale.users[uid]).toBeUndefined();
	expect((afterStale.removals as Record<string, unknown>)?.[uid]).toBeDefined();

	// Now another tab performs a genuinely newer re-login at uid: the newer login must win.
	const relogin = new Specialuser(
		accountRecord("h2@rebase.test", "a.rebase.test", "fresh-tok-2", {id: "2"}),
	);
	relogin.json.login_gen = `${(Date.now() + 10_000).toString(36)}-relogin`;
	localStorage.setItem(
		"userinfos",
		JSON.stringify({
			currentuser: uid,
			users: {[uid]: relogin.toJSON()},
		}),
	);

	const afterRelogin = readStoredAccounts()!;
	expect(afterRelogin.users[uid]?.token).toBe("fresh-tok-2");
	expect((afterRelogin.removals as Record<string, unknown>)?.[uid]).toBeUndefined();
});

it("TASK-224 (H3 ledger): a newer re-login at an old key converges through the rekey ledger over an older moved record", () => {
	vi.spyOn(console, "warn").mockImplementation(() => {});
	localStorage.setItem("userinfos", JSON.stringify({currentuser: null, users: {}}));

	// Older login moves old -> new (recording rekeys[old] -> new).
	const first = adduser(accountRecord("h3l@relogin.test", "old.h3.test", "older-tok", {id: "201"}));
	const oldUid = first.uid;
	expect(first.adoptMovedInstanceUrls(urls("new.h3.test"))).toBe(true);
	const newUid = first.uid;

	// User re-logs in at old key (newer login_gen); adduser leaves rekeys[old] in place.
	const newer = adduser(accountRecord("h3l@relogin.test", "old.h3.test", "newer-tok"));
	newer.json.id = "201";

	// Convergence must succeed (newer beats older), landing newer-tok at newUid and removing oldUid.
	expect(newer.tryUpdateLocal()).toBe(true);
	expect(newer.uid).toBe(newUid);
	const stored = JSON.parse(localStorage.getItem("userinfos")!);
	expect(stored.users[newUid]?.token).toBe("newer-tok");
	expect(stored.users[newUid]?.login_gen).toBe(newer.json.login_gen);
	expect(stored.users[oldUid]).toBeUndefined();
});

it("TASK-224 (H3 recovery): a newer session's adoptMovedInstanceUrls replaces an older duplicate at the target key", () => {
	vi.spyOn(console, "warn").mockImplementation(() => {});
	localStorage.setItem("userinfos", JSON.stringify({currentuser: null, users: {}}));

	// Older login sits at newUid (duplicate); newer login sits at oldUid.
	const olderDup = adduser(
		accountRecord("h3r@relogin.test", "new.h3r.test", "older-dup-tok", {id: "202"}),
	);
	const newUid = olderDup.uid;
	const newerLive = adduser(
		accountRecord("h3r@relogin.test", "old.h3r.test", "newer-live-tok", {id: "202"}),
	);
	const oldUid = newerLive.uid;

	expect(newerLive.adoptMovedInstanceUrls(urls("new.h3r.test"))).toBe(true);
	const stored = JSON.parse(localStorage.getItem("userinfos")!);
	expect(stored.users[newUid]?.token).toBe("newer-live-tok");
	expect(stored.users[newUid]?.login_gen).toBe(newerLive.json.login_gen);
	expect(stored.users[oldUid]).toBeUndefined();
});

it("TASK-223 (M2): rebaseAccountsOverlay enforces ledger caps, ignores __proto__, handles corrupt remote, and drops conflicted refused moves", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	// 1. Caps (64 removals, 16 rekeys) + __proto__ safety.
	const u1 = new Specialuser(accountRecord("cap@rebase.test", "a.cap.test", "tok-1", {id: "1"}));
	const baseRemovals: Record<string, {at: number}> = {};
	const baseRekeys: Record<
		string,
		{to: string; serverurls: ReturnType<typeof urls>; token: null; at: number}
	> = {};
	for (let i = 0; i < 60; i++) baseRemovals[`rem${i}@thttps://a.t`] = {at: 100 + i};
	for (let i = 0; i < 14; i++) {
		baseRekeys[`rk${i}@thttps://old.t`] = {
			to: `rk${i}@thttps://new.t`,
			serverurls: urls("new.t"),
			token: null,
			at: 100 + i,
		};
	}
	localStorage.setItem(
		"userinfos",
		JSON.stringify({
			currentuser: u1.uid,
			users: {[u1.uid]: u1.toJSON()},
			removals: baseRemovals,
			rekeys: baseRekeys,
		}),
	);

	let full = true;
	stubLocalStorageQuota(() => full);
	const localRemovals = {...baseRemovals};
	const localRekeys = {...baseRekeys};
	for (let i = 60; i < 66; i++) localRemovals[`rem${i}@thttps://a.t`] = {at: 200 + i};
	for (let i = 14; i < 18; i++) {
		localRekeys[`rk${i}@thttps://old.t`] = {
			to: `rk${i}@thttps://new.t`,
			serverurls: urls("new.t"),
			token: null,
			at: 200 + i,
		};
	}
	const localStr = JSON.stringify({
		currentuser: u1.uid,
		users: {[u1.uid]: u1.toJSON()},
		removals: localRemovals,
		rekeys: localRekeys,
	});
	expect(() => writeAccounts(localStr)).toThrow(DOMException);

	// Remote adds 6 more removals, 4 more rekeys, and a JSON "__proto__" key.
	full = false;
	const remoteRemovals = {...baseRemovals};
	const remoteRekeys = {...baseRekeys};
	for (let i = 70; i < 76; i++) remoteRemovals[`rem${i}@thttps://a.t`] = {at: 300 + i};
	for (let i = 20; i < 24; i++) {
		remoteRekeys[`rk${i}@thttps://old.t`] = {
			to: `rk${i}@thttps://new.t`,
			serverurls: urls("new.t"),
			token: null,
			at: 300 + i,
		};
	}
	const remoteJson =
		'{"currentuser":null,"users":{"__proto__":{"polluted":true}},' +
		`"removals":${JSON.stringify(remoteRemovals)},"rekeys":${JSON.stringify(remoteRekeys)}}`;
	localStorage.setItem("userinfos", remoteJson);

	const rebased = readStoredAccounts()!;
	expect(Object.keys(rebased.removals as Record<string, unknown>).length).toBeLessThanOrEqual(64);
	expect(Object.keys(rebased.rekeys as Record<string, unknown>).length).toBeLessThanOrEqual(16);
	expect(({} as Record<string, unknown>).polluted).toBeUndefined();

	// 2. Corrupt remote drops stale overlay rather than masking corruption.
	resetSettingOverlayForTests();
	localStorage.setItem(
		"userinfos",
		JSON.stringify({currentuser: u1.uid, users: {[u1.uid]: u1.toJSON()}}),
	);
	full = true;
	u1.username = "BeforeCorrupt";
	full = false;
	localStorage.setItem("userinfos", "{corrupt");
	expect(readItem("userinfos")).toBe("{corrupt");

	// 3. Refused move is dropped if remote modified the source record.
	resetSettingOverlayForTests();
	const m = new Specialuser(accountRecord("mv@rebase.test", "old.mv.test", "tok-1", {id: "5"}));
	const oldUid = m.uid;
	const mBase = JSON.parse(JSON.stringify(m.toJSON()));
	localStorage.setItem(
		"userinfos",
		JSON.stringify({currentuser: oldUid, users: {[oldUid]: mBase}}),
	);
	full = true;
	expect(m.adoptMovedInstanceUrls(urls("new.mv.test"))).toBe(false);
	const newUid = m.uid;
	full = false;
	localStorage.setItem(
		"userinfos",
		JSON.stringify({currentuser: oldUid, users: {[oldUid]: {...mBase, token: "remote-rotated"}}}),
	);
	const afterConflict = readStoredAccounts()!;
	expect(afterConflict.users[oldUid]?.token).toBe("remote-rotated");
	expect(afterConflict.users[newUid]).toBeUndefined();
});

it("TASK-223: null-base sessionStorage handoff preserves foreign accounts written before loadAccountHandoff", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	localStorage.removeItem("userinfos");

	let full = true;
	stubLocalStorageQuota(() => full);
	const sess = adduser(accountRecord("nullbase@rebase.test", "a.nb.test", "tok-sess", {id: "1"}));
	carryAccountsAcrossNavigation();

	// Before the navigated page boots, another tab writes an account into localStorage.
	const foreign = new Specialuser(
		accountRecord("foreign@rebase.test", "a.nb.test", "tok-foreign", {id: "2"}),
	);
	full = false;
	localStorage.setItem(
		"userinfos",
		JSON.stringify({currentuser: foreign.uid, users: {[foreign.uid]: foreign.toJSON()}}),
	);
	loadAccountHandoff();

	const rebased = readStoredAccounts()!;
	expect(rebased.users[sess.uid]?.token).toBe("tok-sess");
	expect(rebased.users[foreign.uid]?.token).toBe("tok-foreign");
});

it("TASK-223: direct writeAccounts honors drop when another tab wiped site data under an active overlay", () => {
	const u1 = accountRecord("drop@direct.test", "a.drop.test", "tok-1", {id: "1"});
	const u1Uid = "drop@direct.testhttps://a.drop.test";
	localStorage.setItem("userinfos", JSON.stringify({currentuser: u1Uid, users: {[u1Uid]: u1}}));

	let full = true;
	stubLocalStorageQuota(() => full);
	expect(() =>
		writeAccounts(
			JSON.stringify({currentuser: u1Uid, users: {[u1Uid]: {...u1, username: "Refused"}}}),
		),
	).toThrow(DOMException);

	// Another tab wipes site data.
	full = false;
	localStorage.removeItem("userinfos");

	// A stale direct writeAccounts must honor drop and signal false rather than resurrecting wiped accounts.
	expect(
		writeAccounts(
			JSON.stringify({currentuser: u1Uid, users: {[u1Uid]: {...u1, username: "Stale"}}}),
		),
	).toBe(false);
	expect(localStorage.getItem("userinfos")).toBeNull();

	// Same through saveAccounts: a dropped write reports false so callers do not treat it as landed.
	localStorage.setItem("userinfos", JSON.stringify({currentuser: u1Uid, users: {[u1Uid]: u1}}));
	full = true;
	expect(
		saveAccounts(
			JSON.stringify({currentuser: u1Uid, users: {[u1Uid]: {...u1, username: "Refused2"}}}),
		),
	).toBe(false);
	full = false;
	localStorage.removeItem("userinfos");
	expect(
		saveAccounts(
			JSON.stringify({currentuser: u1Uid, users: {[u1Uid]: {...u1, username: "Stale2"}}}),
		),
	).toBe(false);
	expect(localStorage.getItem("userinfos")).toBeNull();
});

it("TASK-224: proxySave skips the large-value rollback probe when the session is superseded", async () => {
	vi.spyOn(console, "info").mockImplementation(() => {});
	localStorage.setItem("userinfos", JSON.stringify({currentuser: null, users: {}}));

	const login1 = adduser(
		accountRecord("proxy@superseded.test", "chat.test", "dead-tok", {id: "1"}),
	);
	const staleTab = getBulkUsers().users[login1.uid] as InstanceType<typeof Specialuser>;

	await login1.remove();
	adduser(accountRecord("proxy@superseded.test", "chat.test", "fresh-tok", {id: "1"}));

	const updateSpy = vi.spyOn(staleTab, "updateLocal");
	staleTab.localuserStore.big = {pad: "x".repeat(5000)};

	expect(updateSpy).toHaveBeenCalledTimes(1);
	expect(JSON.parse(localStorage.getItem("userinfos")!).users[login1.uid].token).toBe("fresh-tok");
});

it("PR #316(1): updateLocal, adoptMovedInstanceUrls, and healInterleavedMove treat writeAccounts returning false as not landed", () => {
	const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
	vi.spyOn(console, "warn").mockImplementation(() => {});

	const seedOverlayThenWipeOnWrite = (
		uid: string,
		record: Record<string, unknown>,
		wipeOnRead: number,
		extra?: Record<string, unknown>,
	) => {
		resetSettingOverlayForTests();
		const baseBlob = JSON.stringify({currentuser: uid, users: {[uid]: record}, ...extra});
		localStorage.setItem("userinfos", baseBlob);
		// Enter refusal overlay via a quota refusal so writeAccounts will run rebaseAccountsOverlay.
		let full = true;
		const setSpy = stubLocalStorageQuota(() => full);
		expect(() =>
			writeAccounts(
				JSON.stringify({currentuser: uid, users: {[uid]: {...record, username: "ov"}}, ...extra}),
			),
		).toThrow(DOMException);
		full = false;
		setSpy.mockRestore();
		// Simulate another tab wiping localStorage right before writeAccounts()'s raw read:
		// earlier readStoredAccounts()/preWrite reads see baseBlob so execution reaches writeAccounts(),
		// whose raw read #wipeOnRead then sees null -> rebase drops -> writeAccounts returns false.
		const realGetItem = Storage.prototype.getItem;
		let reads = 0;
		const getSpy = vi.spyOn(Storage.prototype, "getItem").mockImplementation(function (
			this: Storage,
			key: string,
		) {
			if (this === localStorage && key === "userinfos") {
				reads++;
				if (reads >= wipeOnRead) {
					localStorage.removeItem("userinfos");
					return null;
				}
			}
			return realGetItem.call(this, key);
		});
		return {
			getReads: () => reads,
			restore: () => getSpy.mockRestore(),
		};
	};

	// 1. updateLocal: Read 1 = readStoredAccounts, Read 2 = raw preWrite, Read 3 = writeAccounts.
	//    When writeAccounts returns false, must throw NotFoundError, keep storeKeyUid, and return false.
	{
		errorSpy.mockClear();
		const oldUid = "w1@drop.testhttps://old.w1.test";
		const u = new Specialuser(accountRecord("w1@drop.test", "new.w1.test", "t1", {id: "1"}));
		u.storeKeyUid = oldUid;
		sessionStorage.setItem("currentuser", oldUid);
		const {getReads, restore} = seedOverlayThenWipeOnWrite(
			oldUid,
			{...accountRecord("w1@drop.test", "old.w1.test", "t1", {id: "1"})},
			3,
		);
		try {
			expect(u.tryUpdateLocal()).toBe(false);
			expect(getReads()).toBeGreaterThanOrEqual(3);
			expect(
				errorSpy.mock.calls.some((call) => String(call[0]).includes("underneath the save")),
			).toBe(true);
			expect(u.storeKeyUid).toBe(oldUid);
			expect(sessionStorage.getItem("currentuser")).toBe(oldUid);
		} finally {
			restore();
		}
	}

	// 2. adoptMovedInstanceUrls: Read 1 = readStoredAccounts (before), Read 2 = readStoredAccounts (info),
	//    Read 3 = writeAccounts. When writeAccounts returns false, must return false and arm storeKeyUid.
	{
		errorSpy.mockClear();
		const u = new Specialuser(accountRecord("w2@drop.test", "old.w2.test", "t2", {id: "2"}));
		const oldUid = u.uid;
		sessionStorage.setItem("currentuser", oldUid);
		const {getReads, restore} = seedOverlayThenWipeOnWrite(oldUid, u.toJSON(), 3);
		try {
			expect(u.adoptMovedInstanceUrls(urls("new.w2.test"))).toBe(false);
			expect(getReads()).toBeGreaterThanOrEqual(3);
			expect(
				errorSpy.mock.calls.some((call) => String(call[0]).includes("underneath the save")),
			).toBe(true);
			expect(u.storeKeyUid).toBe(oldUid);
			expect(sessionStorage.getItem("currentuser")).toBe(oldUid);
		} finally {
			restore();
		}
	}

	// 3. healInterleavedMove: Read 1 = readStoredAccounts, Read 2 = writeAccounts.
	//    When writeAccounts returns false, must return false and keep storeKeyUid/pick.
	{
		const oldUid = "w3@drop.testhttps://old.w3.test";
		const toUid = "w3@drop.testhttps://new.w3.test";
		const u = new Specialuser(accountRecord("w3@drop.test", "new.w3.test", "t3", {id: "3"}));
		u.storeKeyUid = oldUid;
		sessionStorage.setItem("currentuser", oldUid);
		const {getReads, restore} = seedOverlayThenWipeOnWrite(
			oldUid,
			accountRecord("w3@drop.test", "old.w3.test", "t3", {id: "3"}),
			2,
		);
		try {
			expect(u.healInterleavedMove(oldUid, toUid, {id: "3", token: null}, 1000)).toBe(false);
			expect(getReads()).toBeGreaterThanOrEqual(2);
			expect(u.storeKeyUid).toBe(oldUid);
			expect(sessionStorage.getItem("currentuser")).toBe(oldUid);
		} finally {
			restore();
		}
	}
});

it("TASK-162: rebaseAccountsOverlay merges pendingLogouts conflicts by attempts/since without Date.now()", () => {
	const host = "merge.cookie.test";
	const api = `https://${host}/api/v9`;
	const rebase = (base: unknown, local: unknown, remote: unknown) => {
		const res = rebaseAccountsOverlay(
			JSON.stringify(base),
			JSON.stringify(local),
			JSON.stringify(remote),
		);
		expect(res.kind).toBe("rebased");
		return JSON.parse(res.value!) as {pendingLogouts?: Record<string, unknown>};
	};

	// 1. Concurrent attempt increments on the same entry merge attempts=max, since=min.
	const sameEntry = rebase(
		{users: {}, pendingLogouts: {[host]: {api, attempts: 1, since: 1000}}},
		{users: {}, pendingLogouts: {[host]: {api, attempts: 4, since: 1000}}},
		{users: {}, pendingLogouts: {[host]: {api, attempts: 2, since: 1000}}},
	);
	expect(sameEntry.pendingLogouts?.[host]).toEqual({api, attempts: 4, since: 1000});

	// 2. Legacy string upgraded on both sides at slightly different timestamps keeps max attempts + min since.
	const legacyUpgrade = rebase(
		{users: {}, pendingLogouts: {[host]: api}},
		{users: {}, pendingLogouts: {[host]: {api, attempts: 3, since: 2005}}},
		{users: {}, pendingLogouts: {[host]: {api, attempts: 1, since: 2000}}},
	);
	expect(legacyUpgrade.pendingLogouts?.[host]).toEqual({api, attempts: 3, since: 2000});

	// 3. One side legacy string, other side upgraded object: keeps object's persisted since and max attempts.
	const mixedLegacy = rebase(
		{users: {}, pendingLogouts: {}},
		{users: {}, pendingLogouts: {[host]: {api, attempts: 2, since: 3000}}},
		{users: {}, pendingLogouts: {[host]: api}},
	);
	expect(mixedLegacy.pendingLogouts?.[host]).toEqual({api, attempts: 2, since: 3000});

	// 4. Foreign delete wins over local attempt increment.
	const foreignDelete = rebase(
		{users: {}, pendingLogouts: {[host]: {api, attempts: 1, since: 1000}}},
		{users: {}, pendingLogouts: {[host]: {api, attempts: 2, since: 1000}}},
		{users: {}, pendingLogouts: {}},
	);
	expect(foreignDelete.pendingLogouts?.[host]).toBeUndefined();

	// 5. Newer orphan on the same api wins over an older orphan's attempt increment.
	const localNewerOrphan = rebase(
		{users: {}, pendingLogouts: {[host]: {api, attempts: 5, since: 1000}}},
		{users: {}, pendingLogouts: {[host]: {api, attempts: 0, since: 5000}}},
		{users: {}, pendingLogouts: {[host]: {api, attempts: 6, since: 1000}}},
	);
	expect(localNewerOrphan.pendingLogouts?.[host]).toEqual({api, attempts: 0, since: 5000});

	const remoteNewerOrphan = rebase(
		{users: {}, pendingLogouts: {[host]: {api, attempts: 5, since: 1000}}},
		{users: {}, pendingLogouts: {[host]: {api, attempts: 6, since: 1000}}},
		{users: {}, pendingLogouts: {[host]: {api, attempts: 0, since: 5000}}},
	);
	expect(remoteNewerOrphan.pendingLogouts?.[host]).toEqual({api, attempts: 0, since: 5000});

	// 6. Different api conflict keeps remote.
	const diffApi = rebase(
		{users: {}, pendingLogouts: {[host]: {api, attempts: 1, since: 1000}}},
		{
			users: {},
			pendingLogouts: {[host]: {api: `https://${host}/v1/api/v9`, attempts: 3, since: 2000}},
		},
		{
			users: {},
			pendingLogouts: {[host]: {api: `https://${host}/v2/api/v9`, attempts: 1, since: 1500}},
		},
	);
	expect(diffApi.pendingLogouts?.[host]).toEqual({
		api: `https://${host}/v2/api/v9`,
		attempts: 1,
		since: 1500,
	});

	// 7. Absent in base: two differing-since orphans on the same api keep the newer orphan's
	//    own attempts/since in both directions (never poisoning a fresh orphan with stale counts).
	const noBaseRemoteNewer = rebase(
		{users: {}},
		{users: {}, pendingLogouts: {[host]: {api, attempts: 9, since: 1000}}},
		{users: {}, pendingLogouts: {[host]: {api, attempts: 0, since: 5000}}},
	);
	expect(noBaseRemoteNewer.pendingLogouts?.[host]).toEqual({api, attempts: 0, since: 5000});

	const noBaseLocalNewer = rebase(
		{users: {}},
		{users: {}, pendingLogouts: {[host]: {api, attempts: 0, since: 5000}}},
		{users: {}, pendingLogouts: {[host]: {api, attempts: 9, since: 1000}}},
	);
	expect(noBaseLocalNewer.pendingLogouts?.[host]).toEqual({api, attempts: 0, since: 5000});

	// 8. Both sides recorded newer orphans than base with different timestamps: newer since wins.
	const bothNewerLocalWins = rebase(
		{users: {}, pendingLogouts: {[host]: {api, attempts: 5, since: 1000}}},
		{users: {}, pendingLogouts: {[host]: {api, attempts: 0, since: 7000}}},
		{users: {}, pendingLogouts: {[host]: {api, attempts: 1, since: 5000}}},
	);
	expect(bothNewerLocalWins.pendingLogouts?.[host]).toEqual({api, attempts: 0, since: 7000});

	const bothNewerRemoteWins = rebase(
		{users: {}, pendingLogouts: {[host]: {api, attempts: 5, since: 1000}}},
		{users: {}, pendingLogouts: {[host]: {api, attempts: 1, since: 5000}}},
		{users: {}, pendingLogouts: {[host]: {api, attempts: 0, since: 7000}}},
	);
	expect(bothNewerRemoteWins.pendingLogouts?.[host]).toEqual({api, attempts: 0, since: 7000});

	// 9. Prototype-pollution keys in pendingLogouts are ignored safely.
	const protoBase = JSON.stringify({users: {}, pendingLogouts: {}});
	const protoRemote = JSON.stringify({users: {other: {token: "t"}}, pendingLogouts: {}});
	const protoLocal = `{"users":{},"pendingLogouts":{"__proto__":{"api":"${api}","attempts":0,"since":1000},"constructor":{"api":"${api}","attempts":0,"since":1000},"prototype":{"api":"${api}","attempts":0,"since":1000}}}`;
	const protoRes = rebaseAccountsOverlay(protoBase, protoLocal, protoRemote);
	expect(protoRes.kind).toBe("rebased");
	const protoParsed = JSON.parse(protoRes.value!) as {pendingLogouts?: Record<string, unknown>};
	expect(Object.keys(protoParsed.pendingLogouts ?? {})).toEqual([]);
});
