import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {recordRequests} from "./test/setup";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("./localuser");
const {apiFetch, resetUnauthorizedNavForTests} = await import("./utils/apiFetch");
const {CSRF_HEADER, buildAccountHeaders, deriveHeaders, resetCredentialWarnOnceForTests} =
	await import("./utils/accountHeaders");
const {pageNav} = await import("./utils/netUtils");
const {adduser} = await import("./utils/utils");

const API = "http://origin-guard.test/api/v9";
const FOREIGN = "http://elsewhere.test/collect";
const savedUserinfos = localStorage.getItem("userinfos");

function restoreStore() {
	if (savedUserinfos !== null) localStorage.setItem("userinfos", savedUserinfos);
	else localStorage.removeItem("userinfos");
}

beforeEach(() => {
	restoreStore();
	resetUnauthorizedNavForTests();
	// The strip warning fires once per target origin per module state: every row judges fresh.
	resetCredentialWarnOnceForTests();
});

afterEach(() => {
	vi.restoreAllMocks();
	restoreStore();
	resetUnauthorizedNavForTests();
});

function headerAccount() {
	return adduser({
		serverurls: {
			api: API,
			cdn: "http://origin-guard.test",
			gateway: "ws://origin-guard.test",
			wellknown: "http://origin-guard.test",
		},
		email: "guard@example.test",
		token: "fake-guard-token",
		loggedin: true,
	});
}

describe("apiFetch sends an account's credential only to that account's API origin", () => {
	it("keeps the token on a request to the account's own API", async () => {
		const requests = recordRequests(API + "/users/@me", () => Response.json({id: "1"}));
		await apiFetch(API + "/users/@me", {headers: buildAccountHeaders(headerAccount())});
		expect(requests).toHaveLength(1);
		expect(requests[0].headers.get("Authorization")).toBe("fake-guard-token");
	});

	it("follows the account to the API a bad-domain recovery moved it to", async () => {
		// The reconnect recovery (Localuser's errorBackoff) stores the new URLs as
		// userinfo.json.serverurls: the account's serverurls must read that very record.
		const user = headerAccount();
		const MOVED = "http://moved-guard.test/api/v9";
		user.json.serverurls = {...user.json.serverurls, api: MOVED};
		expect(user.serverurls.api).toBe(MOVED);
		const requests = recordRequests(MOVED + "/users/@me", () => Response.json({id: "1"}));
		await apiFetch(MOVED + "/users/@me", {headers: buildAccountHeaders(user)});
		expect(requests).toHaveLength(1);
		expect(requests[0].headers.get("Authorization")).toBe("fake-guard-token");
	});

	it("keeps the account's uid when a recovery moves its wellknown", () => {
		const user = headerAccount();
		const uid = user.uid;
		user.json.serverurls = {...user.json.serverurls, wellknown: "http://moved-guard.test"};
		expect(user.serverurls.wellknown).toBe("http://moved-guard.test");
		expect(user.uid).toBe(uid);
	});

	it("drops a second-factor proof off-origin too", async () => {
		vi.spyOn(console, "warn").mockImplementation(() => {});
		const requests = recordRequests(FOREIGN);
		const headers = deriveHeaders(buildAccountHeaders(headerAccount()), {
			extra: {"X-Discord-MFA-Authorization": "fake-mfa-proof"},
		});
		await apiFetch(FOREIGN, {headers});
		expect(requests).toHaveLength(1);
		expect(requests[0].headers.get("X-Discord-MFA-Authorization")).toBeNull();
		expect(requests[0].headers.get("Authorization")).toBeNull();
	});

	it("keeps a second-factor proof on the account's own API", async () => {
		const requests = recordRequests(API + "/users/@me", () => Response.json({id: "1"}));
		const headers = deriveHeaders(buildAccountHeaders(headerAccount()), {
			extra: {"X-Discord-MFA-Authorization": "fake-mfa-proof"},
		});
		await apiFetch(API + "/users/@me", {headers});
		expect(requests).toHaveLength(1);
		expect(requests[0].headers.get("X-Discord-MFA-Authorization")).toBe("fake-mfa-proof");
		expect(requests[0].headers.get("Authorization")).toBe("fake-guard-token");
	});

	it("treats the same host on another scheme as another origin", async () => {
		vi.spyOn(console, "warn").mockImplementation(() => {});
		const other = "https://origin-guard.test/api/v9/users/@me";
		const requests = recordRequests(other);
		await apiFetch(other, {headers: buildAccountHeaders(headerAccount())});
		expect(requests).toHaveLength(1);
		expect(requests[0].headers.get("Authorization")).toBeNull();
	});

	it("fails closed on a URL that never parses", async () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		const seen: (string | null)[] = [];
		vi.spyOn(globalThis, "fetch").mockImplementation(async (_input, init) => {
			seen.push(new Headers(init?.headers).get("Authorization"));
			return new Response(null, {status: 204});
		});
		await apiFetch("http://[bad", {headers: buildAccountHeaders(headerAccount())});
		expect(seen).toEqual([null]);
		expect(warn).toHaveBeenCalledWith(expect.stringContaining("credential"), "an unparseable URL");
	});

	it("never logs the account out over a 401 from another origin", async () => {
		vi.spyOn(console, "warn").mockImplementation(() => {});
		const nav = vi.spyOn(pageNav, "go").mockImplementation(() => {});
		const user = headerAccount();
		recordRequests(FOREIGN, () => Response.json({message: "401: Unauthorized"}, {status: 401}));
		const probe = recordRequests(API + "/users/@me", () =>
			Response.json({message: "401: Unauthorized"}, {status: 401}),
		);
		await apiFetch(FOREIGN, {headers: buildAccountHeaders(user)});
		await new Promise((resolve) => setTimeout(resolve, 50));
		expect(probe).toHaveLength(0);
		expect(nav).not.toHaveBeenCalled();
		expect(user.loggedin).toBe(true);
	});

	it("drops the token from a timed request to another origin, and warns", async () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		const requests = recordRequests(FOREIGN);
		const headers = buildAccountHeaders(headerAccount());
		await apiFetch(FOREIGN, {method: "POST", headers, body: "{}"});
		expect(requests).toHaveLength(1);
		expect(requests[0].headers.get("Authorization")).toBeNull();
		// Only the credential goes: the rest of the caller's headers still apply.
		expect(requests[0].headers.get("Content-type")).toBe("application/json; charset=UTF-8");
		expect(warn).toHaveBeenCalledWith(
			expect.stringContaining("credential"),
			"http://elsewhere.test",
		);
		// The caller's headers object is shared (Localuser.headers): it is never mutated.
		expect(headers.Authorization).toBe("fake-guard-token");
	});

	it("drops the token from an untimed request (timeoutMs: 0) to another origin", async () => {
		vi.spyOn(console, "warn").mockImplementation(() => {});
		const requests = recordRequests(FOREIGN);
		await apiFetch(FOREIGN, {
			method: "PUT",
			headers: buildAccountHeaders(headerAccount(), {json: false}),
			timeoutMs: 0,
		});
		expect(requests).toHaveLength(1);
		expect(requests[0].headers.get("Authorization")).toBeNull();
	});

	it("judges a Request input by its own URL", async () => {
		vi.spyOn(console, "warn").mockImplementation(() => {});
		const requests = recordRequests(FOREIGN);
		await apiFetch(new Request(FOREIGN), {headers: buildAccountHeaders(headerAccount())});
		expect(requests).toHaveLength(1);
		expect(requests[0].headers.get("Authorization")).toBeNull();
	});

	it("treats a same-host request on another port as another origin", async () => {
		vi.spyOn(console, "warn").mockImplementation(() => {});
		const other = "http://origin-guard.test:8081/api/v9/users/@me";
		const requests = recordRequests(other);
		await apiFetch(other, {headers: buildAccountHeaders(headerAccount())});
		expect(requests).toHaveLength(1);
		expect(requests[0].headers.get("Authorization")).toBeNull();
	});

	it("fails closed for an account with no known API", async () => {
		vi.spyOn(console, "warn").mockImplementation(() => {});
		const requests = recordRequests(API + "/users/@me", () => Response.json({id: "1"}));
		await apiFetch(API + "/users/@me", {
			headers: buildAccountHeaders({uid: "no-api", token: "fake-guard-token"}),
		});
		expect(requests).toHaveLength(1);
		expect(requests[0].headers.get("Authorization")).toBeNull();
	});

	it("drops a cookie account's CSRF marker off-origin, so the request carries no cookies", async () => {
		vi.spyOn(console, "warn").mockImplementation(() => {});
		const requests = recordRequests(FOREIGN);
		const cookie = {uid: "cookie-guard", authMode: "cookie" as const, serverurls: {api: API}};
		await apiFetch(FOREIGN, {headers: buildAccountHeaders(cookie)});
		expect(requests).toHaveLength(1);
		expect(requests[0].headers.get(CSRF_HEADER)).toBeNull();
		expect(requests[0].credentials).toBe("omit");
	});

	it("sends no cookies off-origin even when the caller asked for them", async () => {
		vi.spyOn(console, "warn").mockImplementation(() => {});
		const requests = recordRequests(FOREIGN);
		await apiFetch(FOREIGN, {
			headers: buildAccountHeaders(headerAccount()),
			credentials: "include",
		});
		expect(requests).toHaveLength(1);
		expect(requests[0].credentials).toBe("omit");
	});

	it("sends another instance's account no page-origin cookies on a relative URL", async () => {
		// The page's own origin may host a different account's cookie session: a request built
		// for this account must not pick it up by the default same-origin credentials mode.
		vi.spyOn(console, "warn").mockImplementation(() => {});
		const requests = recordRequests(location.origin + "/relative-guard");
		await apiFetch("/relative-guard", {headers: buildAccountHeaders(headerAccount())});
		expect(requests).toHaveLength(1);
		expect(requests[0].headers.get("Authorization")).toBeNull();
		expect(requests[0].credentials).toBe("omit");
	});

	it("keeps a cookie account's CSRF marker on its own API", async () => {
		const requests = recordRequests(API + "/users/@me", () => Response.json({id: "1"}));
		const cookie = {uid: "cookie-guard", authMode: "cookie" as const, serverurls: {api: API}};
		await apiFetch(API + "/users/@me", {headers: buildAccountHeaders(cookie)});
		expect(requests).toHaveLength(1);
		expect(requests[0].headers.get(CSRF_HEADER)).toBe("1");
		expect(requests[0].credentials).toBe("include");
	});

	it("keeps the credential on a raw window.fetch to the account's own API", async () => {
		const requests = recordRequests(API + "/users/@me", () => Response.json({id: "1"}));
		await window.fetch(API + "/users/@me", {headers: buildAccountHeaders(headerAccount())});
		expect(requests).toHaveLength(1);
		expect(requests[0].headers.get("Authorization")).toBe("fake-guard-token");
	});

	it("strips the credential from a raw window.fetch to another origin", async () => {
		vi.spyOn(console, "warn").mockImplementation(() => {});
		const requests = recordRequests(FOREIGN);
		const headers = buildAccountHeaders(headerAccount());
		await window.fetch(FOREIGN, {headers});
		expect(requests).toHaveLength(1);
		expect(requests[0].headers.get("Authorization")).toBeNull();
		// The guard takes only the credential: the rest of the caller's headers still apply.
		expect(requests[0].headers.get("Content-type")).toBe("application/json; charset=UTF-8");
		expect(headers.Authorization).toBe("fake-guard-token");
	});

	it("warns once per target origin, not once per stripped request", async () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		const target = "http://warn-once.test/collect";
		const requests = recordRequests(target);
		const headers = buildAccountHeaders(headerAccount());
		await apiFetch(target, {headers});
		await apiFetch(target, {headers});
		expect(requests).toHaveLength(2);
		expect(warn).toHaveBeenCalledTimes(1);
		expect(warn).toHaveBeenCalledWith(
			expect.stringContaining("credential"),
			"http://warn-once.test",
		);
	});
});
