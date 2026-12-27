import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first) — same bootstrap as the other suites.
await import("./localuser");
const {FakeWebSocket, gatewayUser} = await import("./test/gateway");
const {addDeadHost, addInstance, captureRequests} = await import("./test/setup");
const {I18n} = await import("./i18n");
const {adoptRediscovered} = await import("./utils/utils");
await I18n.done;

/** The account's instance: one subdomain of a parent domain other people also host under. */
const home = {
	api: "https://inst.shared.test/api/v9",
	cdn: "https://inst.shared.test",
	gateway: "wss://inst.shared.test",
	wellknown: "https://inst.shared.test",
};

/** An instance's URLs, all on `origin`. */
function urlsAt(origin: string) {
	const host = new URL(origin).host;
	return {
		api: origin + "/api/v9",
		cdn: origin,
		gateway: "wss://" + host,
		wellknown: origin,
	};
}

/** `origin`'s well-known v2 answers with `urls` (base URLs, as an instance serves them). */
function serveWellKnown(origin: string, urls: {api: string; gateway: string; cdn: string}) {
	return captureRequests(
		origin + "/.well-known/spacebar/client",
		() =>
			new Response(
				JSON.stringify({
					api: {baseUrl: urls.api},
					gateway: {baseUrl: urls.gateway},
					cdn: {baseUrl: urls.cdn},
				}),
				{headers: {"Content-Type": "application/json"}},
			),
	);
}

/** A user whose socket keeps dropping, with the give-up path's screen and side effects stubbed. */
function droppingUser(start = home) {
	const user = gatewayUser();
	const stored = {...start};
	const userinfo = {
		status: undefined,
		serverurls: {...start},
		json: {serverurls: {...start}},
		adoptMovedInstanceUrls(urls: typeof start) {
			this.serverurls = urls;
			this.json.serverurls = urls;
			return true;
		},
	};
	Object.assign(user, {
		serverurls: stored,
		info: stored,
		userinfo,
		loaduser: () => {},
		init: vi.fn(async () => {}),
		unload: vi.fn(),
		fetchingmembers: new Map(),
		memberLookupDrops: new Map(),
		noncemap: new Map(),
		noncebuild: new Map(),
		waitingmembers: new Map(),
	});
	return user;
}

/** Drops the newest socket, then waits out the backoff so the next one exists. */
async function dropAndWait() {
	const before = FakeWebSocket.sockets.length;
	FakeWebSocket.sockets.at(-1)!.emit("close", {code: 1006});
	for (let i = 0; i < 200 && FakeWebSocket.sockets.length === before; i++) {
		await vi.advanceTimersByTimeAsync(1000);
	}
	expect(FakeWebSocket.sockets.length).toBe(before + 1);
}

describe("reconnect backoff re-discovery", () => {
	const RealWebSocket = globalThis.WebSocket;
	beforeEach(() => {
		FakeWebSocket.sockets = [];
		globalThis.WebSocket = FakeWebSocket as unknown as typeof WebSocket;
		vi.useFakeTimers();
		for (const id of ["loading", "load-desc"]) {
			const div = document.createElement("div");
			div.id = id;
			document.body.append(div);
		}
	});
	afterEach(() => {
		globalThis.WebSocket = RealWebSocket;
		vi.useRealTimers();
		document.getElementById("loading")?.remove();
		document.getElementById("load-desc")?.remove();
	});

	it("never moves the account to the parent domain's instance, however many drops", async () => {
		// The account's own instance is down; the parent domain runs an instance of its own.
		addDeadHost("https://inst.shared.test");
		addInstance("https://shared.test");
		const user = droppingUser();
		user.initwebsocket(true);

		for (let drop = 0; drop < 6; drop++) await dropAndWait();

		// Drop 5 is where the apex step used to run; the seventh socket proves it came and went.
		expect(FakeWebSocket.sockets).toHaveLength(7);
		for (const ws of FakeWebSocket.sockets) expect(ws.url).toMatch(/^wss:\/\/inst\.shared\.test/);
		expect(user.serverurls).toMatchObject(home);
		expect(user.userinfo.json.serverurls).toEqual(home);
	});

	it("refuses an API or gateway the instance's own well-known moves to another origin", async () => {
		const start = urlsAt("https://moved.test");
		const asked = serveWellKnown("https://moved.test", {
			api: "https://elsewhere.test",
			gateway: "wss://elsewhere.test",
			cdn: "https://moved.test",
		});
		const user = droppingUser(start);
		user.initwebsocket(true);

		for (let drop = 0; drop < 6; drop++) await dropAndWait();

		expect(asked.length).toBeGreaterThan(0);
		for (const ws of FakeWebSocket.sockets) expect(ws.url).toMatch(/^wss:\/\/moved\.test/);
		expect(user.userinfo.json.serverurls).toEqual(start);
	});

	it("never asks the host's root for an instance served from a path", async () => {
		// The account's instance lives at /~a; the host's root answers for someone else, with
		// the same API and gateway origins but a CDN of its own.
		const start = {
			api: "https://paths.test/~a/api/v9",
			cdn: "https://paths.test/~a",
			gateway: "wss://paths.test",
			wellknown: "https://paths.test/~a",
		};
		const rootAsked = serveWellKnown("https://paths.test", {
			api: "https://paths.test",
			gateway: "wss://paths.test",
			cdn: "https://cdn.other.test",
		});
		const user = droppingUser(start);
		user.initwebsocket(true);

		for (let drop = 0; drop < 6; drop++) await dropAndWait();

		expect(user.serverurls.cdn).toBe("https://paths.test/~a");
		expect(user.userinfo.json.serverurls).toEqual(start);
		expect(rootAsked).toHaveLength(0);
	});

	// A pin, not red-first: the old code adopted these too (and anything else).
	it("adopts what the instance's own well-known says while its API and gateway stay put", async () => {
		const start = urlsAt("https://stays.test");
		const asked = serveWellKnown("https://stays.test", {
			api: "https://stays.test",
			gateway: "wss://stays.test",
			cdn: "https://media.stays.test",
		});
		const user = droppingUser(start);
		user.initwebsocket(true);

		for (let drop = 0; drop < 3; drop++) await dropAndWait();

		expect(asked.length).toBeGreaterThan(0);
		expect(user.serverurls.cdn).toBe("https://media.stays.test");
		expect(user.userinfo.json.serverurls).toMatchObject({
			cdn: "https://media.stays.test",
			wellknown: "https://stays.test",
		});
	});
});

// The helper behind both re-discoveries (the backoff above, and the developer setting that
// re-reads every stored account's well-known, which has no harness of its own).
describe("adoptRediscovered", () => {
	const stored = {...home, value: "Inst"};

	it("keeps the stored URLs when the lookup fails, instead of storing nothing", () => {
		expect(adoptRediscovered(stored, null)).toBe(stored);
	});

	it("keeps the stored URLs when the API or the gateway moves to another origin", () => {
		expect(adoptRediscovered(stored, {...home, api: "https://shared.test/api/v9"})).toBe(stored);
		expect(adoptRediscovered(stored, {...home, gateway: "wss://shared.test"})).toBe(stored);
		expect(adoptRediscovered(stored, {...home, gateway: "not a url"})).toBe(stored);
	});

	it("adopts a same-origin answer, keeping where the account signed in", () => {
		const found = {...home, api: "https://inst.shared.test/v2/api/v9", wellknown: "https://x.test"};
		expect(adoptRediscovered(stored, found)).toEqual({
			...found,
			value: "Inst",
			wellknown: "https://inst.shared.test",
		});
	});
});
