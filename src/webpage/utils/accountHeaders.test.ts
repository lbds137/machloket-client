import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {captureRequests} from "../test/setup.js";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
const {Localuser} = await import("../localuser");
const {Bot} = await import("../bot");
const {User} = await import("../user");
const {acceptInvite} = await import("./acceptInvite.js");
const {authorizeBot, fetchBotInvite} = await import("../oauth2/botInvite.js");
const {Specialuser} = await import("./utils.js");
const {
	CSRF_HEADER,
	accountUidOf,
	applyAccountHeaders,
	buildAccountHeaders,
	credentialsFor,
	deriveHeaders,
	readHeader,
	resetCredentialWarnOnceForTests,
	setXhrAccountHeaders,
} = await import("./accountHeaders.js");

function makeHeaderUser(token = "fake-header-token") {
	return new Specialuser({
		serverurls: {
			api: "https://account-headers.test/api",
			cdn: "https://account-headers.test/cdn",
			gateway: "wss://account-headers.test/gateway",
			wellknown: "https://account-headers.test",
		},
		email: "header@example.test",
		token,
	});
}

function makeCookieUser() {
	return new Specialuser({
		serverurls: {
			api: "https://account-headers.test/api",
			cdn: "https://account-headers.test/cdn",
			gateway: "wss://account-headers.test/gateway",
			wellknown: "https://account-headers.test",
		},
		email: "cookie@example.test",
		auth_mode: "cookie",
	});
}

describe("buildAccountHeaders", () => {
	it("builds header-mode headers with Authorization, Content-type by default, and no CSRF key", () => {
		const user = makeHeaderUser("fake-tok-1");
		expect(user.authMode).toBeUndefined();

		const h = buildAccountHeaders(user);
		expect(h).toEqual({
			"Content-type": "application/json; charset=UTF-8",
			Authorization: "fake-tok-1",
		});
		expect(CSRF_HEADER in h).toBe(false);

		const noJson = buildAccountHeaders(user, {json: false});
		expect(noJson).toEqual({Authorization: "fake-tok-1"});
		expect("Content-type" in noJson).toBe(false);
		expect(CSRF_HEADER in noJson).toBe(false);
	});

	it("builds cookie-mode headers with CSRF '1' and no Authorization key at all", () => {
		const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
		const user = makeCookieUser();
		expect(errorSpy).not.toHaveBeenCalled();
		expect(user.authMode).toBe("cookie");
		errorSpy.mockRestore();

		const h = buildAccountHeaders(user);
		expect("Authorization" in h).toBe(false);
		expect(h[CSRF_HEADER]).toBe("1");
		expect(h["Content-type"]).toBe("application/json; charset=UTF-8");

		const noJson = buildAccountHeaders(user, {json: false});
		expect("Authorization" in noJson).toBe(false);
		expect(noJson[CSRF_HEADER]).toBe("1");
		expect("Content-type" in noJson).toBe(false);
	});
});

describe("deriveHeaders", () => {
	it("derives headers and pins typing for extra, json: false, conditional extra, and wide extra", () => {
		const headerUser = makeHeaderUser("fake-tok-a");
		const built = buildAccountHeaders(headerUser);

		const withExtra = deriveHeaders(built, {extra: {"X-Discord-MFA-Authorization": "fake-mfa"}});
		// The result's type admits the keys `extra` adds: this line only type-checks if it does.
		const mfaValue: string = withExtra["X-Discord-MFA-Authorization"];
		expect(mfaValue).toBe("fake-mfa");
		expect(withExtra).toEqual({
			"Content-type": "application/json; charset=UTF-8",
			Authorization: "fake-tok-a",
			"X-Discord-MFA-Authorization": "fake-mfa",
		});
		// ...and only those: a key neither `built` nor `extra` declares stays a type error.
		// @ts-expect-error "X-Discord-MFA-Authorisation" is no key of the derived headers
		expect(withExtra["X-Discord-MFA-Authorisation"]).toBeUndefined();

		const withoutJson = deriveHeaders(built, {json: false});
		expect("Content-type" in withoutJson).toBe(false);
		expect(withoutJson.Authorization).toBe("fake-tok-a");
		// @ts-expect-error json: false drops Content-type from the derived type
		expect(withoutJson["Content-type"]).toBeUndefined();

		const mixedCaseBase = {"Content-Type": "text/plain", Authorization: "fake-tok-a"};
		const mixedWithoutJson = deriveHeaders(mixedCaseBase, {json: false});
		expect("Content-Type" in mixedWithoutJson).toBe(false);
		// @ts-expect-error json: false drops every content-type casing from the derived type
		expect(mixedWithoutJson["Content-Type"]).toBeUndefined();

		const replacedJson = deriveHeaders(built, {
			json: false,
			extra: {"Content-Type": "application/json"},
		});
		const replacedCt: string = replacedJson["Content-Type"];
		expect(replacedCt).toBe("application/json");
		// @ts-expect-error the base Content-type spelling was dropped by json: false
		expect(replacedJson["Content-type"]).toBeUndefined();

		const dynamicJson = false as boolean;
		const maybeJson = deriveHeaders(built, {json: dynamicJson});
		const maybeCt: string | undefined = maybeJson["Content-type"];
		expect(maybeCt).toBeUndefined();
		const maybeMixedJson = deriveHeaders(mixedCaseBase, {json: dynamicJson});
		// @ts-expect-error dynamic json: boolean may drop a required Content-Type at runtime
		const requiredMixedCt: string = maybeMixedJson["Content-Type"];
		expect(requiredMixedCt).toBeUndefined();
		const optionalMixedCt: string | undefined = maybeMixedJson["Content-Type"];
		expect(optionalMixedCt).toBeUndefined();

		// Conditional extra: keys may be absent at runtime, so the type keeps them optional while
		// still rejecting unknown keys and remaining assignable to HeadersInit.
		const includeReason = false as boolean;
		const maybeReason = deriveHeaders(built, {
			extra: includeReason ? {"x-audit-log-reason": "cleanup"} : undefined,
		});
		const asInit: HeadersInit = maybeReason;
		expect("x-audit-log-reason" in maybeReason).toBe(false);
		expect(new Headers(asInit).has("x-audit-log-reason")).toBe(false);
		// @ts-expect-error conditional extra may be undefined at runtime
		const requiredReason: string = maybeReason["x-audit-log-reason"];
		expect(requiredReason).toBeUndefined();
		const optionalReason: string | undefined = maybeReason["x-audit-log-reason"];
		expect(optionalReason).toBeUndefined();
		// @ts-expect-error "x-audit-log-reasno" is not a key of the derived headers
		expect(maybeReason["x-audit-log-reasno"]).toBeUndefined();

		const includeReasonTrue = true as boolean;
		const presentReason = deriveHeaders(built, {
			extra: includeReasonTrue ? {"x-audit-log-reason": "cleanup"} : undefined,
		});
		const presentReasonVal: string | undefined = presentReason["x-audit-log-reason"];
		expect(presentReasonVal).toBe("cleanup");

		// Colliding conditional extra keeps a required base key required (with unioned value) and
		// keeps an optional base key optional; json: false + conditional Content-Type keeps it optional.
		const collidingRequired = deriveHeaders(mixedCaseBase, {
			extra: includeReason ? {Authorization: "override"} : undefined,
		});
		const requiredAuth: string = collidingRequired.Authorization;
		expect(requiredAuth).toBe("fake-tok-a");
		const collidingOptional = deriveHeaders(built, {
			extra: includeReason ? {Authorization: "override"} : undefined,
		});
		// @ts-expect-error optional base key stays optional under colliding conditional extra
		const requiredBuiltAuth: string = collidingOptional.Authorization;
		expect(requiredBuiltAuth).toBe("fake-tok-a");
		const optionalBuiltAuth: string | undefined = collidingOptional.Authorization;
		expect(optionalBuiltAuth).toBe("fake-tok-a");
		const conditionalReplacedCt = deriveHeaders(built, {
			json: false,
			extra: includeReason ? {"Content-Type": "application/json"} : undefined,
		});
		// @ts-expect-error conditional replacement Content-Type stays optional
		const requiredReplacedCt: string = conditionalReplacedCt["Content-Type"];
		expect(requiredReplacedCt).toBeUndefined();
		const optionalReplacedCt: string | undefined = conditionalReplacedCt["Content-Type"];
		expect(optionalReplacedCt).toBeUndefined();

		const wideMaybe: Record<string, string> | undefined = undefined;
		const withWideMaybe: HeadersInit = deriveHeaders(built, {extra: wideMaybe});
		expect(withWideMaybe).toEqual(built);
	});
});

describe("account uid tagging", () => {
	it("tags builder output, deriveHeaders output, and applyAccountHeaders targets with the account uid", () => {
		const headerUser = makeHeaderUser("fake-tok-a");
		const cookieUser = makeCookieUser();

		const built = buildAccountHeaders(headerUser);
		expect(accountUidOf({headers: built})).toBe(headerUser.uid);

		const mfa = {"X-Discord-MFA-Authorization": "fake-mfa"};
		const withExtra = deriveHeaders(built, {extra: mfa});
		expect(accountUidOf({headers: withExtra})).toBe(headerUser.uid);

		const withoutJson = deriveHeaders(built, {json: false});
		expect(accountUidOf({headers: withoutJson})).toBe(headerUser.uid);

		// applyAccountHeaders mutates in place, preserves Content-type, and re-tags.
		applyAccountHeaders(built, cookieUser);
		expect(accountUidOf({headers: built})).toBe(cookieUser.uid);
		expect("Authorization" in built).toBe(false);
		expect(built[CSRF_HEADER]).toBe("1");
		expect(built["Content-type"]).toBe("application/json; charset=UTF-8");

		applyAccountHeaders(built, headerUser);
		expect(accountUidOf({headers: built})).toBe(headerUser.uid);
		expect(built.Authorization).toBe("fake-tok-a");
		expect(CSRF_HEADER in built).toBe(false);
		expect(built["Content-type"]).toBe("application/json; charset=UTF-8");
	});

	it("reports undefined for plain literals, derived copies of untagged headers, and Bot headers", () => {
		const user = makeHeaderUser("fake-tok-plain");
		const plain = {
			"Content-type": "application/json; charset=UTF-8",
			Authorization: user.token!, // a header account's fixture: it has one
		};
		expect(accountUidOf({headers: plain})).toBeUndefined();
		expect(accountUidOf({headers: deriveHeaders(plain, {json: false})})).toBeUndefined();
		expect(accountUidOf(undefined)).toBeUndefined();
		expect(accountUidOf({})).toBeUndefined();

		const owner = Object.create(Localuser.prototype) as InstanceType<typeof Localuser>;
		const botUser = Object.create(User.prototype) as InstanceType<typeof User>;
		const bot = new Bot(botUser, "fake-bot-token", owner);
		expect(accountUidOf({headers: bot.headers})).toBeUndefined();
	});

	it("tags requests sent by acceptInvite, fetchBotInvite, authorizeBot, and Specialuser.logout", async () => {
		const user = makeHeaderUser("fake-raw-page-tok");
		const api = user.serverurls.api;
		const fetchSpy = vi.spyOn(globalThis, "fetch");

		captureRequests(api + "/invites/abc", () => Response.json({guild_id: "g1"}));
		await acceptInvite(api, "abc", buildAccountHeaders(user));
		expect(accountUidOf(fetchSpy.mock.calls.at(-1)?.[1])).toBe(user.uid);

		captureRequests(api + "/oauth2/authorize/", () =>
			Response.json({code: 10002, message: "Unknown Application"}, {status: 404}),
		);
		await fetchBotInvite(api, user, "?client_id=9");
		expect(accountUidOf(fetchSpy.mock.calls.at(-1)?.[1])).toBe(user.uid);

		captureRequests(api + "/oauth2/authorize", () => new Response(null, {status: 204}));
		await authorizeBot(api, user, "9", "g1", "8");
		expect(accountUidOf(fetchSpy.mock.calls.at(-1)?.[1])).toBe(user.uid);

		captureRequests(api + "/auth/logout", () => new Response(null, {status: 204}));
		await user.logout();
		expect(accountUidOf(fetchSpy.mock.calls.at(-1)?.[1])).toBe(user.uid);

		fetchSpy.mockRestore();
	});
});

describe("setXhrAccountHeaders", () => {
	// The strip warning fires once per target origin per module state: every row judges fresh,
	// and no row leaks its warn spy.
	beforeEach(() => resetCredentialWarnOnceForTests());
	afterEach(() => vi.restoreAllMocks());

	function makeFakeXhr() {
		const calls: [string, unknown][] = [];
		return {
			withCredentials: false,
			calls,
			setRequestHeader(name: string, value: string) {
				calls.push([name, value]);
			},
		};
	}

	it("sets Authorization for a header account, leaves withCredentials false, and skips Content-type and undefined", () => {
		const user = makeHeaderUser("fake-xhr-tok");
		const xhr = makeFakeXhr();
		setXhrAccountHeaders(
			xhr as unknown as XMLHttpRequest,
			buildAccountHeaders(user),
			"https://account-headers.test/api/v9/channels/1/messages",
		);

		expect(xhr.calls).toEqual([["Authorization", "fake-xhr-tok"]]);
		expect(xhr.withCredentials).toBe(false);

		const emptyXhr = makeFakeXhr();
		const undefHeaders = {"Content-type": "application/json", Authorization: undefined};
		setXhrAccountHeaders(
			emptyXhr as unknown as XMLHttpRequest,
			undefHeaders,
			"https://account-headers.test/api/v9/channels/1/messages",
		);
		expect(emptyXhr.calls).toEqual([]);
		expect(emptyXhr.withCredentials).toBe(false);
	});

	it("sets the CSRF header and withCredentials = true for a cookie account without calling Authorization", () => {
		const user = makeCookieUser();
		const xhr = makeFakeXhr();
		setXhrAccountHeaders(
			xhr as unknown as XMLHttpRequest,
			buildAccountHeaders(user),
			"https://account-headers.test/api/v9/channels/1/messages",
		);

		expect(xhr.calls).toEqual([[CSRF_HEADER, "1"]]);
		expect(xhr.withCredentials).toBe(true);
	});

	it("keeps the credential on a URL whose origin is the account's own API", () => {
		const user = makeHeaderUser("fake-xhr-tok");
		const xhr = makeFakeXhr();
		setXhrAccountHeaders(
			xhr as unknown as XMLHttpRequest,
			buildAccountHeaders(user),
			"https://account-headers.test/api/v9/channels/1/messages",
		);

		expect(xhr.calls).toEqual([["Authorization", "fake-xhr-tok"]]);
		expect(xhr.withCredentials).toBe(false);
	});

	it("sets no credential header for a header account on another origin, and still sets the non-credential ones", () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		const user = makeHeaderUser("fake-xhr-tok");
		const xhr = makeFakeXhr();
		setXhrAccountHeaders(
			xhr as unknown as XMLHttpRequest,
			buildAccountHeaders(user),
			"http://elsewhere.test/x",
		);

		expect(xhr.calls).toEqual([]);
		expect(xhr.withCredentials).toBe(false);
		expect(warn).toHaveBeenCalledWith(
			expect.stringContaining("credential"),
			"http://elsewhere.test",
		);

		// The guard takes only the credential: every other header still goes (Content-type stays
		// the caller's to set, as before).
		const traced = deriveHeaders(buildAccountHeaders(user), {
			extra: {"X-Custom-Trace": "trace"},
		});
		const tracedXhr = makeFakeXhr();
		setXhrAccountHeaders(tracedXhr as unknown as XMLHttpRequest, traced, "http://elsewhere.test/x");
		expect(tracedXhr.calls).toEqual([["X-Custom-Trace", "trace"]]);
	});

	it("a reused XHR: a stripped send doesn't keep withCredentials from a later permitted one", () => {
		vi.spyOn(console, "warn").mockImplementation(() => {});
		const user = makeCookieUser();
		const xhr = makeFakeXhr();
		// First send, cross-origin: the credential is stripped and withCredentials forced false.
		setXhrAccountHeaders(
			xhr as unknown as XMLHttpRequest,
			buildAccountHeaders(user),
			"http://elsewhere.test/x",
		);
		expect(xhr.calls).toEqual([]);
		expect(xhr.withCredentials).toBe(false);
		// resend() re-opens the same XHR: the cookie account's next send, on its own API
		// origin (CSRF "1" headers), arms withCredentials again.
		setXhrAccountHeaders(
			xhr as unknown as XMLHttpRequest,
			buildAccountHeaders(user),
			"https://account-headers.test/api/v9/channels/1/messages",
		);
		expect(xhr.calls).toEqual([[CSRF_HEADER, "1"]]);
		expect(xhr.withCredentials).toBe(true);
	});

	it("a reused XHR: a permitted send doesn't leave withCredentials armed on a later stripped one", () => {
		vi.spyOn(console, "warn").mockImplementation(() => {});
		const user = makeCookieUser();
		const xhr = makeFakeXhr();
		// First send, on the account's own API origin: arms withCredentials and CSRF header.
		setXhrAccountHeaders(
			xhr as unknown as XMLHttpRequest,
			buildAccountHeaders(user),
			"https://account-headers.test/api/v9/channels/1/messages",
		);
		expect(xhr.calls).toEqual([[CSRF_HEADER, "1"]]);
		expect(xhr.withCredentials).toBe(true);
		// Second send on the same XHR, cross-origin: strips credential AND drops withCredentials.
		xhr.calls.length = 0;
		setXhrAccountHeaders(
			xhr as unknown as XMLHttpRequest,
			buildAccountHeaders(user),
			"http://elsewhere.test/x",
		);
		expect(xhr.calls).toEqual([]);
		expect(xhr.withCredentials).toBe(false);
	});

	it("sets no CSRF header and leaves withCredentials false for a cookie account on another origin", () => {
		vi.spyOn(console, "warn").mockImplementation(() => {});
		const user = makeCookieUser();
		const xhr = makeFakeXhr();
		setXhrAccountHeaders(
			xhr as unknown as XMLHttpRequest,
			buildAccountHeaders(user),
			"http://elsewhere.test/x",
		);

		expect(xhr.calls).toEqual([]);
		expect(xhr.withCredentials).toBe(false);
	});
});

describe("readHeader and credentialsFor", () => {
	it("reads headers case-insensitively from records, Headers instances, and tuple arrays", () => {
		expect(readHeader({"x-machloket-csrf": "1"}, CSRF_HEADER)).toBe("1");
		expect(readHeader(new Headers([[CSRF_HEADER, "1"]]), "x-machloket-csrf")).toBe("1");
		expect(readHeader([["X-Machloket-Csrf", "1"]], CSRF_HEADER)).toBe("1");
		expect(readHeader(undefined, CSRF_HEADER)).toBeNull();
	});

	it("implements rules (a)–(e) plus marked unknown host and unmarked host in both sets", () => {
		const apiHosts = new Set(["api.header.test", "api.both.test"]);
		const cookieHosts = new Set(["api.cookie.test", "api.both.test"]);

		const headerUrl = new URL("https://api.header.test/api/v9/users/@me");
		const cookieUrl = new URL("https://api.cookie.test/api/v9/users/@me");
		const bothUrl = new URL("https://api.both.test/api/v9/users/@me");
		const unknownUrl = new URL("https://unknown.test/api/v9/auth/login");
		const marked = {headers: {[CSRF_HEADER]: "1"}};
		const unmarked = {headers: {Authorization: "fake-tok"}};
		const sameOriginMarked: RequestInit = {credentials: "same-origin", ...marked};

		// (a) caller set init.credentials -> that
		expect(credentialsFor(headerUrl, {credentials: "omit"}, apiHosts, cookieHosts)).toBe("omit");
		expect(credentialsFor(cookieUrl, sameOriginMarked, apiHosts, cookieHosts)).toBe("same-origin");

		// (b) request carries the CSRF marker -> "include", whatever the host
		expect(credentialsFor(cookieUrl, marked, apiHosts, cookieHosts)).toBe("include");
		expect(credentialsFor(unknownUrl, marked, apiHosts, cookieHosts)).toBe("include");

		// (c) host in cookieModeHosts (unmarked) -> undefined
		expect(credentialsFor(cookieUrl, undefined, apiHosts, cookieHosts)).toBeUndefined();
		expect(credentialsFor(bothUrl, unmarked, apiHosts, cookieHosts)).toBeUndefined();

		// (d) host in apiHosts (and not in cookieModeHosts) -> "include"
		expect(credentialsFor(headerUrl, undefined, apiHosts, cookieHosts)).toBe("include");

		// (e) else -> undefined
		expect(credentialsFor(unknownUrl, undefined, apiHosts, cookieHosts)).toBeUndefined();
	});

	it("keys cookieModeHosts by hostname so a cookie slot on one port withholds credentials on another port (TASK-160)", () => {
		const apiHosts = new Set(["shared.test:3001", "shared.test:3002"]);
		const cookieHosts = new Set(["shared.test"]);
		const otherPortUrl = new URL("http://shared.test:3002/api/v9/users/@me");
		const marked = {headers: {[CSRF_HEADER]: "1"}};
		const unmarked = {headers: {Authorization: "header-tok"}};

		// Cookies ignore port: an unmarked request to :3002 must not carry :3001's shared cookie.
		expect(credentialsFor(otherPortUrl, unmarked, apiHosts, cookieHosts)).toBeUndefined();
		expect(credentialsFor(otherPortUrl, undefined, apiHosts, cookieHosts)).toBeUndefined();
		// Explicit CSRF marker still opts into credentials.
		expect(credentialsFor(otherPortUrl, marked, apiHosts, cookieHosts)).toBe("include");
	});
});
