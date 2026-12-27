import {afterEach, beforeEach, expect, it, vi} from "vitest";
import {captureRequests} from "./test/setup";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
const {Localuser} = await import("./localuser");
const {I18n} = await import("./i18n");
await I18n.done;

const API = "http://ping.test/api/v9";
const WELLKNOWN = "http://ping.test";

// The app keeps a userinfos record from its first load on; each test starts with an empty one.
beforeEach(() => {
	localStorage.setItem("userinfos", "{}");
});

afterEach(() => {
	vi.restoreAllMocks();
	localStorage.removeItem("userinfos");
	document.body.replaceChildren();
});

function localuser() {
	const user = Object.assign(Object.create(Localuser.prototype), {
		info: {api: API, wellknown: WELLKNOWN},
		headers: {},
		instancePing: {name: "Unknown"},
	}) as InstanceType<typeof Localuser>;
	vi.spyOn(user, "pageTitle").mockImplementation(() => {});
	return user;
}

const cached = () =>
	(JSON.parse(localStorage.getItem("userinfos") ?? "{}") as {instances?: Record<string, unknown>})
		.instances?.[WELLKNOWN];

it("a ping the server refused isn't kept as the instance's details", async () => {
	captureRequests(API + "/ping", () =>
		Response.json({message: "You are being rate limited.", retry_after: 1}, {status: 429}),
	);
	const user = localuser();

	await user.pingEndpoint();

	expect(cached()).toBeUndefined();
	expect(user.instancePing.name).toBe("Unknown");
});

it("details kept from an earlier refused ping are asked for again", async () => {
	localStorage.setItem(
		"userinfos",
		// setDefaults gives every stored userinfos a `users` map; one without it reads as unusable.
		JSON.stringify({users: {}, instances: {[WELLKNOWN]: {message: "You are being rate limited."}}}),
	);
	captureRequests(API + "/ping", () => Response.json({instance: {name: "Home"}}));
	const user = localuser();

	await user.pingEndpoint();

	expect(user.instancePing?.name).toBe("Home");
	expect(cached()).toEqual({instance: {name: "Home"}, fetchedAt: expect.any(Number)});
});

it("a ping write re-reads after its awaits: an adoption that lands mid-round-trip reverts nothing (R2-1)", async () => {
	const email = "pinger@ping.test";
	const oldUid = email + WELLKNOWN;
	const newUid = email + "http://moved-ping.test";
	const serverurls = {
		api: API,
		cdn: "http://ping.test/cdn",
		gateway: "ws://ping.test/gateway",
		wellknown: WELLKNOWN,
	};
	localStorage.setItem(
		"userinfos",
		JSON.stringify({
			currentuser: oldUid,
			users: {
				[oldUid]: {serverurls, email, token: "pinger-token", loggedin: true},
			},
		}),
	);
	// The foreign adoption lands while the ping is on the wire: the record moves O→N and
	// its ledger entry lands, as another tab's convergence write would.
	captureRequests(API + "/ping", () => {
		const info = JSON.parse(localStorage.getItem("userinfos")!);
		info.users[newUid] = {
			...info.users[oldUid],
			serverurls: {...info.users[oldUid].serverurls, wellknown: "http://moved-ping.test"},
		};
		delete info.users[oldUid];
		info.rekeys = {
			[oldUid]: {
				to: newUid,
				serverurls: {...serverurls, wellknown: "http://moved-ping.test"},
				token: "pinger-token",
				at: 1,
			},
		};
		localStorage.setItem("userinfos", JSON.stringify(info));
		return Response.json({instance: {name: "Home"}});
	});

	const user = localuser();
	await user.pingEndpoint();

	const after = JSON.parse(localStorage.getItem("userinfos")!);
	// The foreign re-key survives the ping's write...
	expect(after.users[newUid]).toBeDefined();
	expect(after.users[newUid].token).toBe("pinger-token");
	expect(after.users[oldUid]).toBeUndefined();
	expect(after.rekeys[oldUid]).toMatchObject({to: newUid, at: 1});
	// ...and the ping's own instances field landed in the same store.
	expect(after.instances[WELLKNOWN]).toEqual({
		instance: {name: "Home"},
		fetchedAt: expect.any(Number),
	});
	expect(user.instancePing?.name).toBe("Home");
});

it("instance stats the server won't give say why", async () => {
	captureRequests(API + "/policies/stats", () =>
		Response.json({code: 50013, message: "Missing Permissions"}, {status: 403}),
	);

	await localuser().instanceStats();

	expect(document.body.textContent).toContain(I18n.requestFailed("Missing Permissions"));
});

it("instance stats with non-numeric / {toString: 0} counts renders without throwing or drawing [object Object] (TASK-33)", async () => {
	captureRequests(API + "/policies/stats", () =>
		Response.json({
			counts: {
				user: {toString: 0},
				guild: {nested: true},
				message: 42,
				members: null,
			},
		}),
	);

	await expect(localuser().instanceStats()).resolves.toBeUndefined();

	const text = document.body.textContent ?? "";
	expect(text).toContain(I18n.instanceStats.messages("42"));
	expect(text).not.toContain("[object Object]");
	expect(text).not.toContain("null");
});

it("instance stats accepts non-negative integer counts and digit strings, falling back to the unavailable placeholder otherwise", async () => {
	captureRequests(API + "/policies/stats", () =>
		Response.json({
			counts: {
				user: "1234",
				guild: "  56 ",
				message: "",
				members: "not-a-number",
			},
		}),
	);

	await expect(localuser().instanceStats()).resolves.toBeUndefined();

	const text = document.body.textContent ?? "";
	expect(I18n.instanceStats.unavailable()).toBe("—");
	expect(text).toContain(I18n.instanceStats.users("1234"));
	expect(text).toContain(I18n.instanceStats.servers("56"));
	expect(text).toContain(I18n.instanceStats.messages(I18n.instanceStats.unavailable()));
	expect(text).toContain(I18n.instanceStats.members(I18n.instanceStats.unavailable()));
	expect(text).not.toContain("not-a-number");

	document.body.replaceChildren();
	captureRequests(API + "/policies/stats", () =>
		Response.json({
			counts: {
				user: 0,
				guild: -1,
				message: 1.5,
				members: 9,
			},
		}),
	);
	await expect(localuser().instanceStats()).resolves.toBeUndefined();
	const numText = document.body.textContent ?? "";
	expect(numText).toContain(I18n.instanceStats.users("0"));
	expect(numText).toContain(I18n.instanceStats.servers(I18n.instanceStats.unavailable()));
	expect(numText).toContain(I18n.instanceStats.messages(I18n.instanceStats.unavailable()));
	expect(numText).toContain(I18n.instanceStats.members("9"));
});

it("a ping that never got through leaves the instance unnamed, and the title still set", async () => {
	captureRequests(API + "/ping", () => Promise.reject(new TypeError("Failed to fetch")));
	const user = localuser();

	await user.pingEndpoint();

	expect(user.instancePing.name).toBe("Unknown");
	expect(user.pageTitle).toHaveBeenCalledWith(I18n.loading());
	expect(cached()).toBeUndefined();
});

it("reuses a fresh cached ping within its TTL without refetching (TASK-68 P11)", async () => {
	let pings = 0;
	captureRequests(API + "/ping", () => {
		pings++;
		return Response.json({instance: {name: "Home"}});
	});
	localStorage.setItem("userinfos", JSON.stringify({users: {}}));

	const first = localuser();
	await first.pingEndpoint();
	expect(pings).toBe(1);
	expect(first.instancePing.name).toBe("Home");
	expect((cached() as {fetchedAt?: unknown})?.fetchedAt).toEqual(expect.any(Number));

	const second = localuser();
	await second.pingEndpoint();
	expect(pings).toBe(1);
	expect(second.instancePing.name).toBe("Home");
});

it("refreshes a cached ping once its TTL expires (TASK-68 P11)", async () => {
	const expiredAt = Date.now() - 25 * 60 * 60 * 1000;
	localStorage.setItem(
		"userinfos",
		JSON.stringify({
			users: {},
			instances: {[WELLKNOWN]: {instance: {name: "Old"}, fetchedAt: expiredAt}},
		}),
	);
	captureRequests(API + "/ping", () => Response.json({instance: {name: "Renamed"}}));
	const user = localuser();

	await user.pingEndpoint();

	expect(user.instancePing.name).toBe("Renamed");
	expect(cached()).toMatchObject({instance: {name: "Renamed"}});
	expect((cached() as {fetchedAt: number}).fetchedAt).toBeGreaterThan(expiredAt);
});

it("refreshes a legacy cached ping that carries no fetchedAt timestamp (TASK-68 P11)", async () => {
	localStorage.setItem(
		"userinfos",
		JSON.stringify({users: {}, instances: {[WELLKNOWN]: {instance: {name: "Legacy"}}}}),
	);
	captureRequests(API + "/ping", () => Response.json({instance: {name: "Fresh"}}));
	const user = localuser();

	await user.pingEndpoint();

	expect(user.instancePing.name).toBe("Fresh");
	expect(cached()).toMatchObject({instance: {name: "Fresh"}, fetchedAt: expect.any(Number)});
});

it("keeps the stale cached ping when the TTL refresh request fails (TASK-68 P11)", async () => {
	const expiredAt = Date.now() - 25 * 60 * 60 * 1000;
	localStorage.setItem(
		"userinfos",
		JSON.stringify({
			users: {},
			instances: {[WELLKNOWN]: {instance: {name: "Cached"}, fetchedAt: expiredAt}},
		}),
	);
	captureRequests(API + "/ping", () => Promise.reject(new TypeError("Failed to fetch")));
	const user = localuser();

	await user.pingEndpoint();

	expect(user.instancePing.name).toBe("Cached");
	expect(cached()).toMatchObject({instance: {name: "Cached"}, fetchedAt: expiredAt});
});

it("sets the loading title before awaiting a stale ping refresh so a slow ping cannot overwrite a loaded channel title", async () => {
	const expiredAt = Date.now() - 25 * 60 * 60 * 1000;
	localStorage.setItem(
		"userinfos",
		JSON.stringify({
			users: {},
			instances: {[WELLKNOWN]: {instance: {name: "Old"}, fetchedAt: expiredAt}},
		}),
	);
	let resolvePing!: (res: Response) => void;
	captureRequests(API + "/ping", () => new Promise<Response>((r) => (resolvePing = r)));
	const user = localuser();

	const pending = user.pingEndpoint();
	expect(user.instancePing.name).toBe("Old");
	expect(user.pageTitle).toHaveBeenCalledWith(I18n.loading());
	(user.pageTitle as ReturnType<typeof vi.fn>).mockClear();

	resolvePing(Response.json({instance: {name: "Renamed"}}));
	await pending;

	expect(user.instancePing.name).toBe("Renamed");
	expect(user.pageTitle).not.toHaveBeenCalled();
});

it("an account removed while the ping is answered isn't stored again with the details", async () => {
	const gone = {email: "gone@ping.test", token: "gone-token"};
	localStorage.setItem("userinfos", JSON.stringify({users: {gone}, currentuser: null}));
	captureRequests(API + "/ping", () => {
		// Logged out (in this tab's switcher, or another tab) while the request is out.
		localStorage.setItem("userinfos", JSON.stringify({users: {}, currentuser: null}));
		return Response.json({instance: {name: "Home"}});
	});

	await localuser().pingEndpoint();

	expect(cached()).toMatchObject({instance: {name: "Home"}});
	expect(JSON.parse(localStorage.getItem("userinfos")!).users).toEqual({});
});
