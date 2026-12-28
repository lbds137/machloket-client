import {afterEach, describe, expect, it, vi} from "vitest";
import {captureRequests} from "./test/setup";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("./localuser");
const {getApiUrlsV1} = await import("./utils/utils");

afterEach(() => {
	vi.restoreAllMocks();
});

/** The first URL getApiUrlsV1 asks for when given `typed`; `expected` is the one it should ask
 * for. Only the request is read, never an answer: the test network (test/setup.ts) answers every
 * host in memory, so nothing here reaches a real server, even where one listens on that port. */
async function firstRequest(typed: string, expected: string) {
	captureRequests(expected, () => new Response("not found", {status: 404}));
	const fetchSpy = vi.spyOn(globalThis, "fetch");
	await getApiUrlsV1(typed);
	const [input] = fetchSpy.mock.calls[0];
	return String(input instanceof Request ? input.url : input);
}

describe("getApiUrlsV1 with a typed address", () => {
	it("a bare loopback host:port is looked up over http://", async () => {
		// `localhost:3001` parses as a URL (scheme `localhost:`), which must not skip the host rule.
		const expected = "http://localhost:3001/.well-known/spacebar";
		expect(await firstRequest("localhost:3001", expected)).toBe(expected);
	});

	it("a bare loopback address is looked up over http:// too", async () => {
		const expected = "http://127.0.0.1:3001/.well-known/spacebar";
		expect(await firstRequest("127.0.0.1:3001", expected)).toBe(expected);
	});

	it("a bare host elsewhere is still looked up over https://", async () => {
		const expected = "https://example.org/.well-known/spacebar";
		expect(await firstRequest("example.org", expected)).toBe(expected);
	});

	it("an address that names its scheme is kept as typed", async () => {
		const expected = "http://example.org:8080/.well-known/spacebar";
		expect(await firstRequest("http://example.org:8080", expected)).toBe(expected);
	});

	it.each([
		["a typed origin", "https://v1-origin.test", null, "https://v1-origin.test/api"],
		["a typed sub-path", "https://v1-sub.test/chat", null, "https://v1-sub.test/chat/api"],
		["a typed api path", "https://v1-path.test/api", null, "https://v1-path.test/api"],
		[
			"a well-known api without a path",
			"https://v1-wk.test",
			"https://gw.v1-wk.test",
			"https://gw.v1-wk.test/api",
		],
	])("asks for the domains under /api: %s", async (_, typed, wellKnownApi, apiBase) => {
		const seen: string[] = [];
		vi.spyOn(globalThis, "fetch").mockImplementation(async (input: RequestInfo | URL) => {
			const url = String(input instanceof Request ? input.url : input);
			seen.push(url);
			return wellKnownApi && url.endsWith("/.well-known/spacebar")
				? Response.json({api: wellKnownApi})
				: new Response("not found", {status: 404});
		});

		await getApiUrlsV1(typed);

		expect(seen).toEqual([`${typed}/.well-known/spacebar`, `${apiBase}/policies/instance/domains`]);
	});

	it("aborts and falls back within API_TIMEOUT_MS when /.well-known/spacebar hangs", async () => {
		const {API_TIMEOUT_MS} = await import("./utils/apiFetch");
		vi.useFakeTimers();
		try {
			const seen: string[] = [];
			vi.spyOn(globalThis, "fetch").mockImplementation(
				(input: RequestInfo | URL, init?: RequestInit) => {
					const url = String(input instanceof Request ? input.url : input);
					seen.push(url);
					if (url.endsWith("/.well-known/spacebar")) {
						return new Promise<Response>((_, rej) => {
							init?.signal?.addEventListener("abort", () =>
								rej(new DOMException("aborted", "AbortError")),
							);
						});
					}
					return Promise.resolve(new Response("not found", {status: 404}));
				},
			);

			let outcome: {verdict: string; urls?: unknown} = {verdict: "unsettled"};
			void getApiUrlsV1("https://v1-wk-hang.test").then(
				(urls) => (outcome = {verdict: "settled", urls}),
				() => (outcome = {verdict: "error"}),
			);

			await vi.advanceTimersByTimeAsync(API_TIMEOUT_MS + 5_000);
			// The fallback's 404 body is read in real time, which advancing fake timers doesn't wait
			// for; waitFor polls on the real clock (and steps the fake one 50 ms per check).
			await vi.waitFor(() => expect(outcome.verdict).toBe("settled"));
			expect(outcome.urls).toBeNull();
			expect(seen).toContain("https://v1-wk-hang.test/api/policies/instance/domains");
		} finally {
			vi.useRealTimers();
		}
	});

	it("aborts and returns null within API_TIMEOUT_MS when /policies/instance/domains hangs", async () => {
		const {API_TIMEOUT_MS} = await import("./utils/apiFetch");
		vi.useFakeTimers();
		try {
			let domainsRequested = false;
			vi.spyOn(globalThis, "fetch").mockImplementation(
				(input: RequestInfo | URL, init?: RequestInit) => {
					const url = String(input instanceof Request ? input.url : input);
					if (url.endsWith("/.well-known/spacebar")) {
						return Promise.resolve(Response.json({api: "https://v1-dom-hang.test/api"}));
					}
					if (url.endsWith("/policies/instance/domains")) {
						domainsRequested = true;
						return new Promise<Response>((_, rej) => {
							init?.signal?.addEventListener("abort", () =>
								rej(new DOMException("aborted", "AbortError")),
							);
						});
					}
					return Promise.resolve(new Response("not found", {status: 404}));
				},
			);

			let outcome: {verdict: string; urls?: unknown} = {verdict: "unsettled"};
			void getApiUrlsV1("https://v1-dom-hang.test").then(
				(urls) => (outcome = {verdict: "settled", urls}),
				() => (outcome = {verdict: "error"}),
			);

			// Let /.well-known/spacebar's Response.json() settle so the /policies/instance/domains
			// discoveryJson call arms its timer before advancing the full budget.
			await vi.waitFor(() => expect(domainsRequested).toBe(true));
			await vi.advanceTimersByTimeAsync(API_TIMEOUT_MS + 5_000);
			await vi.waitFor(() => expect(outcome.verdict).toBe("settled"));
			expect(outcome.urls).toBeNull();
		} finally {
			vi.useRealTimers();
		}
	});

	it("rejects non-string discoveryJson fields cleanly instead of stringifying undefined", async () => {
		const {getApiUrlsV2} = await import("./utils/utils");
		vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
			Response.json({api: {baseUrl: 123}, gateway: {baseUrl: null}, cdn: {}}),
		);
		expect(await getApiUrlsV2("https://bad-v2-shape.test")).toBeNull();

		vi.spyOn(globalThis, "fetch")
			.mockResolvedValueOnce(Response.json({api: "https://bad-v1-shape.test/api"}))
			.mockResolvedValueOnce(
				Response.json({apiEndpoint: "https://bad-v1-shape.test/api", gateway: 42, cdn: null}),
			);
		expect(await getApiUrlsV1("https://bad-v1-shape.test")).toBeNull();
	});

	it("appends /api on paths that merely contain the substring 'api' (e.g. /rapid)", async () => {
		const seen: string[] = [];
		vi.spyOn(globalThis, "fetch").mockImplementation(async (input: RequestInfo | URL) => {
			const url = String(input instanceof Request ? input.url : input);
			seen.push(url);
			if (url.endsWith("/.well-known/spacebar")) {
				return Response.json({api: "https://v1-rapid.test/rapid"});
			}
			if (url.endsWith("/policies/instance/domains")) {
				return Response.json({
					apiEndpoint: "https://v1-rapid.test/rapid",
					gateway: "wss://v1-rapid.test",
					cdn: "https://cdn.v1-rapid.test",
				});
			}
			return new Response("not found", {status: 404});
		});

		const urls = await getApiUrlsV1("https://v1-rapid.test");

		expect(seen).toEqual([
			"https://v1-rapid.test/.well-known/spacebar",
			"https://v1-rapid.test/rapid/api/policies/instance/domains",
			"https://v1-rapid.test/rapid/api/ping",
		]);
		// /ping returned 404 in the mock, so getApiUrlsV1 returns null after probing the right URLs.
		expect(urls).toBeNull();
	});

	it("trims trailing slashes in getApiUrlsV2 before fetching well-known and storing wellknown", async () => {
		const {getApiUrlsV2} = await import("./utils/utils");
		const seen: string[] = [];
		vi.spyOn(globalThis, "fetch").mockImplementation(async (input: RequestInfo | URL) => {
			const url = String(input instanceof Request ? input.url : input);
			seen.push(url);
			if (url === "https://v2-slash.test/.well-known/spacebar/client") {
				return Response.json({
					api: {baseUrl: "https://v2-slash.test"},
					gateway: {baseUrl: "wss://v2-slash.test"},
					cdn: {baseUrl: "https://cdn.v2-slash.test"},
				});
			}
			return new Response("not found", {status: 404});
		});

		const urls = await getApiUrlsV2("https://v2-slash.test///");

		expect(seen).toEqual(["https://v2-slash.test/.well-known/spacebar/client"]);
		expect(urls?.wellknown).toBe("https://v2-slash.test");
	});
});
