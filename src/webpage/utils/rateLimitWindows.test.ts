import {describe, expect, it, vi} from "vitest";
import {
	armRateLimit,
	rateLimitKey,
	rateLimitRemaining,
	rateLimitWaiterCountForTests,
	rateLimitWindowCountForTests,
	readBodyBounded,
	resetRateLimitsForTests,
	waitRateLimit,
} from "./rateLimitWindows";

// The registry is standalone (no app module needed): the suite's beforeEach resets it.
const A = "http://kn.test/api/v9";

describe("rateLimitKey", () => {
	it("normalizes the query, case, trailing slashes and percent-escapes of the path", () => {
		expect(rateLimitKey(A + "/Channels/%31/Messages/?limit=5")).toEqual({
			base: A,
			bucket: "GET channels/1/messages",
		});
	});

	it("keeps a bad percent-escape raw", () => {
		expect(rateLimitKey(A + "/x%E0%A4%A")).toEqual({base: A, bucket: "GET x%e0%a4%a"});
	});

	it("is null for a URL with no /vN segment (not an API call)", () => {
		expect(rateLimitKey("http://kn.test/instances.json")).toBeNull();
	});

	// The server's counter key: METHOD + the route pattern + the canonical major id.
	it("reads the three documented examples", () => {
		expect(rateLimitKey(A + "/channels/12/messages?limit=100")?.bucket).toBe(
			"GET channels/12/messages",
		);
		expect(
			rateLimitKey(A + "/channels/12/messages/34/reactions/%F0%9F%91%8D/@me", "PUT")?.bucket,
		).toBe("PUT channels/12/messages/:id/reactions/:emoji/@me");
		expect(rateLimitKey(A + "/channels/12/messages", "POST")?.bucket).toBe(
			"POST channels/12/messages",
		);
	});

	it("collapses a webhook's token segment and the ids after it, keeping only the webhook id", () => {
		expect(rateLimitKey(A + "/webhooks/7")?.bucket).toBe("GET webhooks/7");
		expect(rateLimitKey(A + "/webhooks/7/tok3n")?.bucket).toBe("GET webhooks/7/:token");
		expect(rateLimitKey(A + "/webhooks/7/tok3n/messages/99")?.bucket).toBe(
			"GET webhooks/7/:token/messages/:id",
		);
		expect(rateLimitKey(A + "/webhooks/7/AbCdEf/messages/100")?.bucket).toBe(
			rateLimitKey(A + "/webhooks/7/otherToken/messages/99")?.bucket,
		);
		expect(rateLimitKey(A + "/webhooks/8/tok3n/messages/99")?.bucket).toBe(
			"GET webhooks/8/:token/messages/:id",
		);
	});

	it("two message ids on one channel share a reactions bucket, two channels don't", () => {
		const react = (channel: string, message: string) =>
			rateLimitKey(A + `/channels/${channel}/messages/${message}/reactions/%F0%9F%91%8D/@me`, "PUT")
				?.bucket;
		expect(react("12", "34")).toBe(react("12", "35"));
		expect(react("12", "34")).not.toBe(react("13", "34"));
	});

	it("GET and POST on one path are separate buckets", () => {
		expect(rateLimitKey(A + "/channels/12/messages", "POST")?.bucket).not.toBe(
			rateLimitKey(A + "/channels/12/messages")?.bucket,
		);
	});

	it("a Request input uses its own method", () => {
		const req = new Request(A + "/channels/12/messages", {method: "POST"});
		expect(rateLimitKey(req)?.bucket).toBe("POST channels/12/messages");
	});
});

describe("the registry's windows", () => {
	it("a global window arms every bucket of its base, and no other base", () => {
		armRateLimit(A + "/channels/1/messages", {global: true, retry_after: 0.2});

		expect(rateLimitRemaining(A + "/channels/1/messages")).toBeGreaterThan(0);
		expect(rateLimitRemaining(A + "/guilds/9")).toBeGreaterThan(0);
		expect(rateLimitRemaining("http://other.test/api/v9/guilds/9")).toBe(0);
	});

	it("a bucket window arms only its own path", () => {
		armRateLimit(A + "/channels/1/messages", {retry_after: 0.2});

		expect(rateLimitRemaining(A + "/channels/1/messages?limit=100")).toBeGreaterThan(0);
		expect(rateLimitRemaining(A + "/channels/2/messages")).toBe(0);
		expect(rateLimitRemaining(A + "/guilds/9")).toBe(0);
	});

	it("a slowmode body (code 20016) never arms a window, even when global", () => {
		armRateLimit(A + "/channels/1/messages", {code: 20016, global: true, retry_after: 0.2});

		expect(rateLimitRemaining(A + "/channels/1/messages")).toBe(0);
		expect(rateLimitRemaining(A + "/guilds/9")).toBe(0);
	});

	it("a shorter window never shortens an armed one", () => {
		armRateLimit(A + "/channels/1/messages", {retry_after: 0.3});
		armRateLimit(A + "/channels/1/messages", {retry_after: 0.05});

		expect(rateLimitRemaining(A + "/channels/1/messages")).toBeGreaterThan(150);
	});
});

// Server TASK-249 exposes the rate-limit headers to a cross-origin client; an instance on older
// code sends none (headers.get answers null), so the body stays the fallback.
describe("the registry's windows from a 429's headers", () => {
	it("a Retry-After header names the wait over the body's retry_after", () => {
		armRateLimit(
			A + "/channels/1/messages",
			{retry_after: 0.05},
			undefined,
			new Headers({"Retry-After": "2"}),
		);

		expect(rateLimitRemaining(A + "/channels/1/messages")).toBeGreaterThan(1500);
	});

	it("X-RateLimit-Global: true arms the whole base, whatever the body says", () => {
		armRateLimit(
			A + "/channels/1/messages",
			{global: false, retry_after: 0.2},
			undefined,
			new Headers({"X-RateLimit-Global": "true", "Retry-After": "1"}),
		);

		expect(rateLimitRemaining(A + "/guilds/9")).toBeGreaterThan(0);
	});

	it.each([
		["no headers", undefined],
		["headers without the rate-limit ones (an older instance)", new Headers()],
		["a non-numeric Retry-After", new Headers({"Retry-After": "soon"})],
		["an empty Retry-After", new Headers({"Retry-After": " "})],
		["a negative Retry-After", new Headers({"Retry-After": "-1"})],
	])("%s: the body's window stands", (_name, headers) => {
		armRateLimit(A + "/channels/1/messages", {retry_after: 0.2}, undefined, headers);

		const left = rateLimitRemaining(A + "/channels/1/messages");
		expect(left).toBeGreaterThan(0);
		expect(left).toBeLessThanOrEqual(200);
	});

	it("caps a header's wait at 30 s", () => {
		armRateLimit(A + "/channels/1/messages", {}, undefined, new Headers({"Retry-After": "600"}));

		expect(rateLimitRemaining(A + "/channels/1/messages")).toBeLessThanOrEqual(30_000);
		expect(rateLimitRemaining(A + "/channels/1/messages")).toBeGreaterThan(29_000);
	});

	// PIN: every response on a route no route limiter covers carries the error limiter's bucket
	// header, a non-limiter 429 included, so "error" can't tell the IP-wide refusal apart.
	it("X-RateLimit-Bucket: error doesn't widen the window to the base", () => {
		armRateLimit(
			A + "/users/@me/settings",
			{retry_after: 0.2},
			"PATCH",
			new Headers({"X-RateLimit-Bucket": "error", "Retry-After": "1"}),
		);

		expect(rateLimitRemaining(A + "/guilds/9")).toBe(0);
	});

	it("a slowmode body still arms nothing, whatever the headers say", () => {
		armRateLimit(
			A + "/channels/1/messages",
			{code: 20016, retry_after: 0.2},
			"POST",
			new Headers({"X-RateLimit-Global": "true", "Retry-After": "5"}),
		);

		expect(rateLimitRemaining(A + "/guilds/9")).toBe(0);
		expect(rateLimitRemaining(A + "/channels/1/messages", "POST")).toBe(0);
	});
});

describe("waitRateLimit", () => {
	it("resumes its callers in the order they started waiting", async () => {
		armRateLimit(A + "/channels/1/messages", {retry_after: 0.1});
		const order: string[] = [];

		const a = waitRateLimit(A + "/channels/1/messages").then(() => order.push("a"));
		const b = waitRateLimit(A + "/channels/1/messages").then(() => order.push("b"));
		await Promise.all([a, b]);

		expect(order).toEqual(["a", "b"]);
	});

	/** Runs `body` with setTimeout faked and Date.now read from `clock.now`; `clock.skew` is
	 * subtracted from the next read only (a timer that fires a tick before the wall clock). */
	async function withClock(
		body: (clock: {now: number; skew: number}) => Promise<void>,
	): Promise<void> {
		const clock = {now: 1_000_000, skew: 0};
		vi.useFakeTimers({toFake: ["setTimeout", "clearTimeout"]});
		const spy = vi.spyOn(Date, "now").mockImplementation(() => {
			const t = clock.now - clock.skew;
			clock.skew = 0;
			return t;
		});
		try {
			await body(clock);
		} finally {
			spy.mockRestore();
			vi.useRealTimers();
		}
	}

	// RED (TASK-92): at HEAD the first waiter re-checks, sees 1 ms left and re-arms; the second sees 0 and goes first.
	it("keeps its callers in order when the timer fires a tick before the window's end", async () => {
		await withClock(async (clock) => {
			const url = A + "/channels/1/messages";
			armRateLimit(url, {retry_after: 0.1});
			const order: string[] = [];
			const a = waitRateLimit(url).then(() => order.push("a"));
			const b = waitRateLimit(url).then(() => order.push("b"));
			await vi.advanceTimersByTimeAsync(0); // the waiters' first checks run and arm their timers
			expect(vi.getTimerCount()).toBeGreaterThan(0);

			clock.now += 100;
			clock.skew = 1;
			await vi.advanceTimersByTimeAsync(100);
			// The first wake read 1 ms left: nobody has resumed yet.
			expect(order).toEqual([]);
			await vi.advanceTimersByTimeAsync(10);
			await Promise.all([a, b]);

			expect(order).toEqual(["a", "b"]);
		});
	});

	// RED (TASK-92): at HEAD a caller arriving after the window's end, before the first waiter's
	// timer has run, sees 0 left and overtakes it.
	it("queues a caller behind earlier waiters even once the window has ended", async () => {
		await withClock(async (clock) => {
			const url = A + "/channels/1/messages";
			armRateLimit(url, {retry_after: 0.1});
			const order: string[] = [];
			const a = waitRateLimit(url).then(() => order.push("a"));
			await vi.advanceTimersByTimeAsync(0); // a's first check runs and arms its timer
			expect(vi.getTimerCount()).toBe(1);

			clock.now += 100;
			const b = waitRateLimit(url).then(() => order.push("b"));
			await vi.advanceTimersByTimeAsync(100);
			await Promise.all([a, b]);

			expect(order).toEqual(["a", "b"]);
		});
	});

	it("a queue on one bucket never holds a caller on another", async () => {
		await withClock(async (clock) => {
			armRateLimit(A + "/channels/1/messages", {retry_after: 0.1});
			const order: string[] = [];
			const a = waitRateLimit(A + "/channels/1/messages").then(() => order.push("a"));
			const b = waitRateLimit(A + "/channels/2/messages").then(() => order.push("b"));

			await b;
			expect(order).toEqual(["b"]);
			clock.now += 100;
			await vi.advanceTimersByTimeAsync(100);
			await a;
		});
	});

	it("waits again when the window was extended while it waited", async () => {
		const url = A + "/channels/1/messages";
		armRateLimit(url, {retry_after: 0.1});
		const started = Date.now();
		const waited = waitRateLimit(url);
		armRateLimit(url, {retry_after: 0.25});

		await waited;

		expect(Date.now() - started).toBeGreaterThanOrEqual(200);
		expect(rateLimitRemaining(url)).toBe(0);
	});

	// PIN (TASK-92 review c): a global window armed while a bucket's callers wait holds them all
	// to its end, and they still resume in the order they started waiting.
	it("a global window armed over a bucket's waiters holds them to its end, still in order", async () => {
		const url = A + "/channels/1/messages";
		armRateLimit(url, {retry_after: 0.05});
		const started = Date.now();
		const order: string[] = [];
		const a = waitRateLimit(url).then(() => order.push("a"));
		const b = waitRateLimit(url).then(() => order.push("b"));
		armRateLimit(A + "/users/@me", {global: true, retry_after: 0.2});

		await Promise.all([a, b]);

		expect(order).toEqual(["a", "b"]);
		expect(Date.now() - started).toBeGreaterThanOrEqual(190);
	});

	// TASK-97 review: a reset that empties a sleeping pump's line leaves it to exit quietly when
	// it wakes, instead of throwing on the missing waiter. (The parked caller is dropped on purpose.)
	it("a pump whose line a reset emptied wakes without throwing", async () => {
		const url = A + "/channels/1/messages";
		const errors: unknown[] = [];
		const onReject = (e: PromiseRejectionEvent) => {
			errors.push(e.reason);
			e.preventDefault();
		};
		window.addEventListener("unhandledrejection", onReject);
		try {
			// Inside the try: if installing the fake timers threw, the listener still comes off.
			vi.useFakeTimers({toFake: ["setTimeout", "clearTimeout", "Date"]});
			armRateLimit(url, {retry_after: 0.05});
			void waitRateLimit(url);
			expect(rateLimitWaiterCountForTests(url)).toBe(1);
			resetRateLimitsForTests();
			await vi.advanceTimersByTimeAsync(100); // past the window: the pump has woken
		} finally {
			vi.useRealTimers();
			// The browser reports an unhandled rejection in a later real task.
			await new Promise((r) => setTimeout(r, 0));
			window.removeEventListener("unhandledrejection", onReject);
		}

		expect(errors).toEqual([]);
	});

	// TASK-89: recreating a deadline after resetRateLimitsForTests while an old pump is still
	// sleeping must not leak the old waiter, wake the new waiter early, or corrupt the new queue.
	it("recreating a pre-reset deadline after resetRateLimitsForTests keeps the new waiter isolated", async () => {
		const url = A + "/channels/1/messages";
		const errors: unknown[] = [];
		const onReject = (e: PromiseRejectionEvent) => {
			errors.push(e.reason);
			e.preventDefault();
		};
		window.addEventListener("unhandledrejection", onReject);
		let oldWoke = false;
		let newWoke = false;
		try {
			vi.useFakeTimers({toFake: ["setTimeout", "clearTimeout", "Date"]});
			// Pre-reset window: 100 ms deadline, old waiter parked on pump 1.
			armRateLimit(url, {retry_after: 0.1});
			void waitRateLimit(url).then(() => {
				oldWoke = true;
			});
			expect(rateLimitWaiterCountForTests(url)).toBe(1);

			resetRateLimitsForTests();

			// Advance 40 ms, then recreate a 100 ms window (deadline T+140, so old pump 1 wakes
			// at T+100 while the recreated window still has 40 ms left).
			await vi.advanceTimersByTimeAsync(40);
			armRateLimit(url, {retry_after: 0.1});
			const b = waitRateLimit(url).then(() => {
				newWoke = true;
			});
			expect(rateLimitWaiterCountForTests(url)).toBe(1);

			// Old pump 1 wakes at T+100: neither waiter may resolve, the new waiter stays queued,
			// and the abandoned pump exits on its first wake without re-arming another sleep.
			await vi.advanceTimersByTimeAsync(60);
			expect(oldWoke).toBe(false);
			expect(newWoke).toBe(false);
			expect(rateLimitWaiterCountForTests(url)).toBe(1);
			// Let old pump 1's 0 ms cleanup check run; only the recreated pump's T+140 timer stays
			// and the new queue is still registered with its waiter.
			await vi.advanceTimersByTimeAsync(1);
			expect(vi.getTimerCount()).toBe(1);
			expect(rateLimitWaiterCountForTests(url)).toBe(1);

			// At T+140 the recreated deadline expires and only the new waiter resolves.
			await vi.advanceTimersByTimeAsync(39);
			await b;
			expect(oldWoke).toBe(false);
			expect(newWoke).toBe(true);
			expect(rateLimitWaiterCountForTests(url)).toBe(0);
		} finally {
			vi.useRealTimers();
			await new Promise((r) => setTimeout(r, 0));
			window.removeEventListener("unhandledrejection", onReject);
		}

		expect(errors).toEqual([]);
	});
});

describe("readBodyBounded", () => {
	it("reads a small 429 body while leaving the original Response unread", async () => {
		const payload = JSON.stringify({retry_after: 1.5, global: false});
		const res = new Response(payload, {status: 429});

		expect(await readBodyBounded(res)).toBe(payload);
		expect(await res.text()).toBe(payload);
	});

	it("returns an empty string for a body-less Response", async () => {
		const res = new Response(null, {status: 429});
		expect(await readBodyBounded(res)).toBe("");
	});

	it("cancels the clone stream when the body stalls past the timeout", async () => {
		let cancelled = false;
		const stream = new ReadableStream<Uint8Array>({
			pull() {
				// Never enqueues or closes: simulates a stalled 429 body.
			},
			cancel() {
				cancelled = true;
			},
		});
		const res = new Response(stream, {status: 429});

		expect(await readBodyBounded(res, 25)).toBeNull();
		// Original branch is still unread; cancelling it now only cancels the underlying
		// tee'd source if readBodyBounded already cancelled its clone branch.
		expect(res.bodyUsed).toBe(false);
		await res.body?.cancel();
		expect(cancelled).toBe(true);
	});

	it("cancels the clone stream and returns null when the body exceeds the byte cap", async () => {
		let cancelled = false;
		let pulls = 0;
		const chunk = new Uint8Array(4096).fill(97); // 4 KiB of 'a'
		const stream = new ReadableStream<Uint8Array>({
			pull(controller) {
				pulls++;
				controller.enqueue(chunk);
			},
			cancel() {
				cancelled = true;
			},
		});
		const res = new Response(stream, {status: 429});

		// A 60 s timeout (past the test timeout) ensures returning null proves the 16 KiB byte cap
		// tripped rather than the timer, without a flaky wall-clock assertion.
		expect(await readBodyBounded(res, 60_000)).toBeNull();
		expect(res.bodyUsed).toBe(false);
		await res.body?.cancel();
		expect(cancelled).toBe(true);
		// 5 x 4 KiB chunks cross the 16 KiB cap; <= 8 allows up to 3 chunks of ReadableStream /
		// Response.clone() tee buffering before cancel() stops further pulls.
		expect(pulls).toBeLessThanOrEqual(8);
	});

	it("returns null without throwing when the Response body was already consumed", async () => {
		const res = new Response('{"retry_after":1}', {status: 429});
		await res.text();
		expect(await readBodyBounded(res)).toBeNull();
	});

	it("allows a body at the exact 16 KiB byte cap and rejects 16 KiB + 1 byte", async () => {
		const atCap = "a".repeat(16_384);
		const okRes = new Response(atCap, {status: 429});
		expect(await readBodyBounded(okRes)).toBe(atCap);

		const overCap = "a".repeat(16_385);
		const overRes = new Response(overCap, {status: 429});
		expect(await readBodyBounded(overRes)).toBeNull();
	});

	it("decodes multi-byte UTF-8 split across chunks and returns null if the stream errors", async () => {
		const emoji = new TextEncoder().encode('{"msg":"👍"}');
		const splitAt = emoji.indexOf(0xf0) + 2; // cut right inside the 4-byte UTF-8 sequence
		const splitStream = new ReadableStream<Uint8Array>({
			start(controller) {
				controller.enqueue(emoji.slice(0, splitAt));
				controller.enqueue(emoji.slice(splitAt));
				controller.close();
			},
		});
		expect(await readBodyBounded(new Response(splitStream, {status: 429}))).toBe('{"msg":"👍"}');

		const erroringStream = new ReadableStream<Uint8Array>({
			pull(controller) {
				controller.error(new Error("network reset"));
			},
		});
		expect(await readBodyBounded(new Response(erroringStream, {status: 429}))).toBeNull();
	});

	it("caches the read per Response so apiFetch and fetchRetryOnce clone and read only once", async () => {
		const payload = JSON.stringify({retry_after: 0.5});
		const res = new Response(payload, {status: 429});
		const cloneSpy = vi.spyOn(res, "clone");

		const [first, second] = await Promise.all([readBodyBounded(res), readBodyBounded(res)]);
		const third = await readBodyBounded(res);

		expect(first).toBe(payload);
		expect(second).toBe(payload);
		expect(third).toBe(payload);
		expect(cloneSpy).toHaveBeenCalledTimes(1);
		expect(await res.text()).toBe(payload);
	});
});

describe("rateLimitKey review fixes", () => {
	// RED (A3): at HEAD a Request's own method wins over the explicit one.
	it("an explicit method wins over a Request's own method", () => {
		const req = new Request(A + "/channels/12/messages");
		expect(rateLimitKey(req, "POST")?.bucket.startsWith("POST ")).toBe(true);
	});

	// RED (A4): at HEAD URL.canParse is called, so a browser without it throws instead of keying.
	it("does not depend on URL.canParse (older browsers lack it)", () => {
		const canParse = Object.getOwnPropertyDescriptor(URL, "canParse");
		Object.defineProperty(URL, "canParse", {value: undefined, configurable: true, writable: true});
		try {
			expect(rateLimitKey(A + "/channels/12/messages")?.bucket).toBe("GET channels/12/messages");
			expect(rateLimitKey("http://[bad")).toBeNull();
		} finally {
			if (canParse) Object.defineProperty(URL, "canParse", canParse);
			else delete (URL as {canParse?: unknown}).canParse;
		}
	});

	// RED (A5): at HEAD the whole path is decoded before splitting, so an encoded slash splits.
	it("an encoded slash inside one segment stays one segment", () => {
		expect(rateLimitKey(A + "/channels/1/messages/2/reactions/a%2Fb/@me", "PUT")?.bucket).toBe(
			"PUT channels/1/messages/:id/reactions/:emoji/@me",
		);
	});

	// RED (A6): at HEAD expired windows are never swept, so the count still holds the dead two.
	it("arming sweeps expired windows, so only live ones are held", async () => {
		armRateLimit(A + "/channels/1/messages", {retry_after: 0.01});
		armRateLimit(A + "/channels/2/messages", {retry_after: 0.01});
		await new Promise((r) => setTimeout(r, 40));

		armRateLimit(A + "/channels/3/messages", {retry_after: 5});

		expect(rateLimitWindowCountForTests()).toBe(1);
	});
});
