import {afterEach, beforeEach, expect, it, vi} from "vitest";

// Design doc D8 item 4 (TASK-199, the owner's "end it everywhere"): a switch to an account
// another tab logged out is refused before the current session is torn down, and a removal
// that lands after the pre-check routes to /login instead of booting the ended account.
// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
const {Localuser} = await import("./localuser");
const {I18n} = await import("./i18n");
const {adduser, Specialuser, SW} = await import("./utils/utils");
const {AccountSwitcher} = await import("./utils/switcher");
const {pageNav} = await import("./utils/netUtils");
const {claimEndedAccountRoute, resetUnauthorizedNavForTests, routeEndedAccountToLogin} =
	await import("./utils/apiFetch");
const {recordRequests} = await import("./test/setup");
const {resetSettingOverlayForTests} = await import("./utils/storage/settingOverlay");
await I18n.done;

const serverurls = {
	api: "http://switchended.test/api/v9",
	cdn: "http://switchended.test/cdn",
	gateway: "ws://switchended.test/gateway",
	wellknown: "http://switchended.test",
};
const savedUserinfos = localStorage.getItem("userinfos");
const savedSnapshotPick = Localuser.users.currentuser;
let swRefreshBefore: Set<unknown>;
const constructed: InstanceType<typeof Localuser>[] = [];

beforeEach(() => {
	for (const id of ["searchBox", "loading", "servers", "channels"]) {
		if (!document.getElementById(id)) {
			const div = document.createElement("div");
			div.id = id;
			document.body.append(div);
		}
	}
	swRefreshBefore = new Set(SW.eventListeners.get("refreshURL"));
});

afterEach(() => {
	vi.restoreAllMocks();
	for (const id of ["searchBox", "loading", "servers", "channels"]) {
		document.getElementById(id)?.remove();
	}
	document.querySelectorAll("dialog, .PopUp, .background").forEach((e) => e.remove());
	for (const u of constructed.splice(0)) u.uncaptureRefreshURL();
	const listeners = SW.eventListeners.get("refreshURL");
	for (const listener of listeners ?? []) {
		if (!swRefreshBefore.has(listener)) listeners?.delete(listener);
	}
	if (savedUserinfos !== null) localStorage.setItem("userinfos", savedUserinfos);
	else localStorage.removeItem("userinfos");
	sessionStorage.removeItem("currentuser");
	Localuser.users.currentuser = savedSnapshotPick;
	resetSettingOverlayForTests();
	resetUnauthorizedNavForTests();
});

function accounts() {
	const a = adduser({serverurls, email: "ended-a@example.test", token: "tok-a", loggedin: true});
	const b = adduser({serverurls, email: "ended-b@example.test", token: "tok-b", loggedin: true});
	b.username = "Bea";
	return {a, b};
}

/** The store as another tab's logout of `uid` leaves it: the record gone, its tombstone in. */
function logOutElsewhere(uid: string) {
	const info = JSON.parse(localStorage.getItem("userinfos")!);
	delete info.users[uid];
	info.removals = {...info.removals, [uid]: {at: Date.now()}};
	localStorage.setItem("userinfos", JSON.stringify(info));
}

it("a pick logged out in another tab is refused before the current session is torn down", async () => {
	vi.spyOn(SW, "postMessage").mockResolvedValue();
	vi.spyOn(Localuser.prototype, "initwebsocket").mockReturnValue(new Promise(() => {}));
	vi.spyOn(console, "warn").mockImplementation(() => {});
	vi.spyOn(console, "error").mockImplementation(() => {});
	const go = vi.spyOn(pageNav, "go").mockImplementation(() => {});
	const {a, b} = accounts();
	const first = new Localuser(a);
	constructed.push(first);
	const onswap = vi.fn((u: InstanceType<typeof Localuser>) => constructed.push(u));
	first.onswap = onswap;
	const unload = vi.spyOn(first, "unload");
	Localuser.users.users[b.uid] = b;
	logOutElsewhere(b.uid);
	const before = localStorage.getItem("userinfos");
	vi.spyOn(AccountSwitcher.prototype, "show").mockResolvedValue(b);

	try {
		await Localuser.showAccountSwitcher(first);

		// The current session stays up: nothing unloaded, no new session, no route.
		expect(unload).not.toHaveBeenCalled();
		expect(first.swapped).not.toBe(true);
		expect(onswap).not.toHaveBeenCalled();
		expect(go).not.toHaveBeenCalled();
		// A notice names the ended account, and it leaves the switcher's list.
		expect(document.body.textContent).toContain(I18n.accountEndedElsewhere("Bea"));
		expect(Localuser.users.users[b.uid]).toBeUndefined();
		// Refusals write nothing.
		expect(localStorage.getItem("userinfos")).toBe(before);
	} finally {
		delete Localuser.users.users[b.uid];
	}
});

it("a removal that lands after the pre-check routes to /login instead of booting the ended account", async () => {
	vi.spyOn(SW, "postMessage").mockResolvedValue();
	vi.spyOn(Localuser.prototype, "initwebsocket").mockReturnValue(new Promise(() => {}));
	vi.spyOn(console, "warn").mockImplementation(() => {});
	vi.spyOn(console, "error").mockImplementation(() => {});
	const go = vi.spyOn(pageNav, "go").mockImplementation(() => {});
	const {a, b} = accounts();
	const first = new Localuser(a);
	constructed.push(first);
	const onswap = vi.fn((u: InstanceType<typeof Localuser>) => constructed.push(u));
	first.onswap = onswap;
	// The other tab's logout lands while this tab tears its session down.
	const realUnload = first.unload.bind(first);
	vi.spyOn(first, "unload").mockImplementation(() => {
		realUnload();
		logOutElsewhere(b.uid);
	});
	vi.spyOn(AccountSwitcher.prototype, "show").mockResolvedValue(b);
	// The snapshot holds the pick, as the switcher's list does: a switch that failed to refuse
	// would write it back.
	Localuser.users.users[b.uid] = b;

	try {
		await Localuser.showAccountSwitcher(first);

		expect(go).toHaveBeenCalledWith("/login");
		expect(onswap).not.toHaveBeenCalled();
		expect(JSON.parse(localStorage.getItem("userinfos")!).users[b.uid]).toBeUndefined();
	} finally {
		delete Localuser.users.users[b.uid];
	}
});

it("pre-check refusal leaves the snapshot slot alone when another live instance already occupies that uid (D8)", async () => {
	vi.spyOn(SW, "postMessage").mockResolvedValue();
	vi.spyOn(Localuser.prototype, "initwebsocket").mockReturnValue(new Promise(() => {}));
	vi.spyOn(console, "warn").mockImplementation(() => {});
	vi.spyOn(console, "error").mockImplementation(() => {});
	const go = vi.spyOn(pageNav, "go").mockImplementation(() => {});
	const {a, b} = accounts();
	const first = new Localuser(a);
	constructed.push(first);
	logOutElsewhere(b.uid);
	// A different live instance (e.g. from a refused re-key window) now sits at b.uid in the snapshot.
	const occupant = new Specialuser({
		serverurls,
		email: "ended-b@example.test",
		token: "live-occupant",
		loggedin: true,
	});
	occupant.storeKeyUid = "ended-b@example.testhttp://other-switchended.test";
	Localuser.users.users[b.uid] = occupant;
	vi.spyOn(AccountSwitcher.prototype, "show").mockResolvedValue(b);

	try {
		await Localuser.showAccountSwitcher(first);

		expect(go).not.toHaveBeenCalled();
		expect(document.body.textContent).toContain(I18n.accountEndedElsewhere("Bea"));
		expect(Localuser.users.users[b.uid]).toBe(occupant);
	} finally {
		delete Localuser.users.users[b.uid];
	}
});

it("post-pre-check race still refuses when another live refused-window instance overwrites the snapshot slot during unload (D8)", async () => {
	vi.spyOn(SW, "postMessage").mockResolvedValue();
	vi.spyOn(Localuser.prototype, "initwebsocket").mockReturnValue(new Promise(() => {}));
	vi.spyOn(console, "warn").mockImplementation(() => {});
	vi.spyOn(console, "error").mockImplementation(() => {});
	const go = vi.spyOn(pageNav, "go").mockImplementation(() => {});
	const {a, b} = accounts();
	const liveUrls = {
		api: "http://live-other.test/api/v9",
		cdn: "http://live-other.test/cdn",
		gateway: "ws://live-other.test/gateway",
		wellknown: "http://live-other.test",
	};
	const liveOther = adduser({
		serverurls: liveUrls,
		email: "ended-b@example.test",
		token: "tok-live-other",
		loggedin: true,
	});
	const first = new Localuser(a);
	constructed.push(first);
	const onswap = vi.fn((u: InstanceType<typeof Localuser>) => constructed.push(u));
	first.onswap = onswap;
	const impostor = new Specialuser({
		serverurls,
		email: "ended-b@example.test",
		token: "tok-live-other",
		loggedin: true,
	});
	impostor.storeKeyUid = liveOther.uid;
	const realUnload = first.unload.bind(first);
	vi.spyOn(first, "unload").mockImplementation(() => {
		realUnload();
		logOutElsewhere(b.uid);
		Localuser.users.users[b.uid] = impostor;
	});
	vi.spyOn(AccountSwitcher.prototype, "show").mockResolvedValue(b);
	Localuser.users.users[b.uid] = b;

	try {
		await Localuser.showAccountSwitcher(first);

		expect(go).toHaveBeenCalledWith("/login");
		expect(onswap).not.toHaveBeenCalled();
		expect(JSON.parse(localStorage.getItem("userinfos")!).users[b.uid]).toBeUndefined();
	} finally {
		delete Localuser.users.users[b.uid];
	}
});

it("pre-check refusal runs the ended-elsewhere outcome on the pick immediately while keeping the active session up (PR #268 low 3)", async () => {
	vi.spyOn(SW, "postMessage").mockResolvedValue();
	vi.spyOn(Localuser.prototype, "initwebsocket").mockReturnValue(new Promise(() => {}));
	vi.spyOn(console, "warn").mockImplementation(() => {});
	vi.spyOn(console, "error").mockImplementation(() => {});
	const go = vi.spyOn(pageNav, "go").mockImplementation(() => {});
	const logouts = recordRequests(`${serverurls.api}/auth/logout`);
	const {a, b} = accounts();
	const first = new Localuser(a);
	constructed.push(first);
	Localuser.users.users[b.uid] = b;
	logOutElsewhere(b.uid);
	vi.spyOn(AccountSwitcher.prototype, "show").mockResolvedValue(b);

	try {
		await Localuser.showAccountSwitcher(first);

		// Pick is ended immediately in memory and gets its bounded header logout, while the active
		// session stays up with no /login route.
		expect(b.json.loggedin).toBe(false);
		await vi.waitFor(() => expect(logouts).toHaveLength(1));
		expect(logouts[0].headers.get("Authorization")).toBe("tok-b");
		expect(go).not.toHaveBeenCalled();
		// Already marked ended: a later refused save does not send a second logout.
		expect(b.tryUpdateLocal()).toBe(false);
		await new Promise((r) => setTimeout(r, 20));
		expect(logouts).toHaveLength(1);
	} finally {
		delete Localuser.users.users[b.uid];
	}
});

it("late refusal shares the page's single /login navigation mark (PR #268 low 1)", async () => {
	vi.spyOn(SW, "postMessage").mockResolvedValue();
	vi.spyOn(Localuser.prototype, "initwebsocket").mockReturnValue(new Promise(() => {}));
	vi.spyOn(console, "warn").mockImplementation(() => {});
	vi.spyOn(console, "error").mockImplementation(() => {});
	const go = vi.spyOn(pageNav, "go").mockImplementation(() => {});
	const {a, b} = accounts();
	const first = new Localuser(a);
	constructed.push(first);
	// Another path (401 or ended-account route) has already scheduled /login for this page.
	routeEndedAccountToLogin(claimEndedAccountRoute(a.uid, a));
	expect(go).toHaveBeenCalledTimes(1);

	const realUnload = first.unload.bind(first);
	vi.spyOn(first, "unload").mockImplementation(() => {
		realUnload();
		logOutElsewhere(b.uid);
	});
	vi.spyOn(AccountSwitcher.prototype, "show").mockResolvedValue(b);
	Localuser.users.users[b.uid] = b;

	try {
		await Localuser.showAccountSwitcher(first);

		expect(go).toHaveBeenCalledTimes(1);
	} finally {
		delete Localuser.users.users[b.uid];
	}
});
