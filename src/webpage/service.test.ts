import {afterEach, expect, it, vi} from "vitest";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first), so load that before utils.
await import("./localuser");
const {SW} = await import("./utils/utils");

afterEach(async () => {
	// Undo the test-only /getupdates override first, so a worker the next test activates
	// fetches the plain fallback answer again.
	await fetch("/__test/sw-updates");
	for (const registration of await navigator.serviceWorker.getRegistrations()) {
		await registration.unregister();
	}
});

// First in the file: a full worker from an earlier test can still be writing its caches after
// its registration is gone.
it("registered for notifications only (the default mode, Android), it leaves the caches alone", async () => {
	for (const name of await caches.keys()) await caches.delete(name);
	await activated(await SW.register(true));
	await new Promise((res) => setTimeout(res, 300));
	expect(await caches.keys()).toEqual([]);
});

it("registers /service.js the way the app does, and it activates", async () => {
	const registration = await SW.register();
	const worker = registration.installing ?? registration.waiting ?? registration.active;
	expect(worker).toBeTruthy();
	if (worker!.state !== "activated") {
		await new Promise<void>((res, rej) => {
			worker!.addEventListener("statechange", () => {
				if (worker!.state === "activated") res();
				if (worker!.state === "redundant") rej(new Error("service worker became redundant"));
			});
		});
	}

	expect(registration.active?.scriptURL).toMatch(/\/service\.js$/);
});

it("in the default mode (no worker), a message to the worker returns instead of polling forever", async () => {
	const {getLocalSettings} = await import("./utils/storage/localSettings");
	const {ServiceWorkerMode} = await import("./utils/storage/localSettings");
	expect(getLocalSettings().serviceWorkerMode).toBe(ServiceWorkerMode.Unregistered);
	const port = SW.port;
	SW.port = undefined;
	try {
		const outcome = await Promise.race([
			SW.postMessage({code: "isDev", dev: false} as never).then(() => "returned"),
			new Promise((res) => setTimeout(() => res("still polling"), 500)),
		]);
		expect(outcome).toBe("returned");
	} finally {
		SW.port = port;
	}
});

async function activated(registration: ServiceWorkerRegistration) {
	const worker = registration.installing ?? registration.waiting ?? registration.active;
	if (worker!.state === "activated") return;
	await new Promise<void>((res, rej) => {
		worker!.addEventListener("statechange", () => {
			if (worker!.state === "activated") res();
			if (worker!.state === "redundant") rej(new Error("service worker became redundant"));
		});
	});
}

it("registered in full, it opens its caches (the control for the test above)", async () => {
	for (const name of await caches.keys()) await caches.delete(name);
	await activated(await SW.register());
	await new Promise((res) => setTimeout(res, 300));
	expect(await caches.keys()).toContain("save");
});

it("leaving the default mode, the caching worker takes over from the notifications-only one at once", async () => {
	await activated(await SW.register(true));
	// A window the notifications-only worker controls (the app reloaded since it registered).
	const frame = document.createElement("iframe");
	frame.src = "/robots.txt";
	const loaded = new Promise((res) => frame.addEventListener("load", res, {once: true}));
	document.body.append(frame);
	await loaded;
	try {
		expect(frame.contentWindow!.navigator.serviceWorker.controller).toBeTruthy();
		const registration = await SW.register();
		await expect
			.poll(() => registration.active?.scriptURL, {timeout: 3000})
			.toMatch(/\/service\.js$/);
	} finally {
		frame.remove();
	}
});

// --- U-sw1: service worker robustness ----------------------------------------------
// These drive the real worker through a connected port (the app's `port` message) and a
// controlled iframe, with /getupdates answered by the vitest-only middleware
// (/__test/sw-updates, vite.config.js).

/** `files` overrides what /files.json answers (a JSON manifest body, so a test's download
 * succeeds); `filesFail` destroys /files.json connections instead. Set alongside `body`:
 * the setter replaces the whole override, so a call without them clears them again — and
 * afterEach's unset call clears everything. */
async function setUpdates(
	body: string,
	type = "text/plain",
	status = 200,
	opts: {files?: string; filesFail?: boolean} = {},
) {
	const params = new URLSearchParams({body, type, status: String(status)});
	if (opts.files !== undefined) {
		params.set("files", opts.files);
	}
	if (opts.filesFail) {
		params.set("filesFail", "1");
	}
	const res = await fetch(`/__test/sw-updates?${params}`);
	expect(res.ok).toBe(true);
}

/** A full caching worker whose activate-time check has settled, with empty caches, plus the
 * controlled frame its controller is read from. The registering document isn't controlled
 * until a reload, but a client created after activation is (the takeover test above). */
async function cachingWorker(opts: {failingUpdates?: boolean} = {}): Promise<{
	controller: ServiceWorker;
	frame: HTMLIFrameElement;
}> {
	// The entry guard leaves checkedrecently true after any settled check (only a thrown
	// check resets it), so a test driving checks through requests activates the worker
	// against a failing /getupdates: its activate-time check throws, and the guard is open.
	if (opts.failingUpdates) {
		const res = await fetch("/__test/sw-updates?body=unreachable&fail=1");
		expect(res.ok).toBe(true);
	}
	const registration = await SW.register();
	await activated(registration);
	const frame = await controlledFrame();
	// The activate-time check fetched /getupdates and (when it saw a real payload) wrote a
	// marker; let it settle, then the test seeds its own cache state.
	await new Promise((res) => setTimeout(res, 2000));
	for (const name of await caches.keys()) await caches.delete(name);
	const controller = frame.contentWindow!.navigator.serviceWorker.controller;
	expect(controller).toBeTruthy();
	return {controller: controller!, frame};
}

function connectPort(controller: ServiceWorker) {
	const mc = new MessageChannel();
	const messages: {code: string; updates?: boolean; count?: number; url?: string}[] = [];
	controller.postMessage({code: "port", port: mc.port2}, [mc.port2]);
	mc.port1.onmessage = (e) => messages.push(e.data);
	return {port: mc.port1, messages};
}

async function seedMarker(text: string) {
	await (await caches.open("cache")).put("/getupdates", new Response(text));
}

async function markerText(): Promise<string | undefined> {
	return await (await (await caches.open("cache")).match("/getupdates"))?.text();
}

/** `diagnose`, when given, runs once on timeout and its text joins the error: a flake's
 * failure line then carries the evidence instead of only "timed out" (TASK-71). */
async function until(
	what: string,
	fn: () => boolean | Promise<boolean>,
	timeoutMs = 5000,
	diagnose?: () => Promise<string>,
) {
	const start = Date.now();
	while (!(await fn())) {
		const elapsed = Date.now() - start;
		if (elapsed > timeoutMs) {
			// `elapsed` is read before the probe runs: the reported wait excludes its own time.
			// A probe that throws must not replace the timeout it was asked to explain.
			let detail = "";
			if (diagnose) {
				try {
					detail = `; ${await diagnose()}`;
				} catch (e) {
					detail = `; diagnose failed: ${String(e)}`;
				}
			}
			throw new Error(`timed out waiting for ${what} after ${elapsed} ms${detail}`);
		}
		await new Promise((res) => setTimeout(res, 50));
	}
}

/** On a missing reply: is the worker behind `port` alive (answers ping within 2 s) or dead,
 * how long the pong took, what the port has delivered so far, and whether the marker the
 * test seeded is still in place. The worker's port handler is async, so a check suspended on
 * an await doesn't block the ping: a pong with no reply means the check is stuck in an await
 * (its fetch or a cache call), not that the worker is wedged. */
async function portDiagnosis(
	port: MessagePort,
	messages: {code: string}[],
	controller: ServiceWorker,
): Promise<string> {
	// Only what arrives after the ping counts as its answer; earlier entries are "before".
	const before = messages.length;
	const seen = messages.map((m) => m.code).join(",") || "none";
	const sent = Date.now();
	port.postMessage({code: "ping"});
	let pong: number | undefined;
	while (Date.now() - sent < 2000) {
		if (messages.slice(before).some((m) => m.code === "pong")) {
			pong = Date.now() - sent;
			break;
		}
		await new Promise((res) => setTimeout(res, 25));
	}
	const after = messages
		.slice(before)
		.map((m) => m.code)
		.join(",");
	let marker: string;
	try {
		marker = JSON.stringify(await markerText());
	} catch (e) {
		marker = `read failed: ${String(e)}`;
	}
	return [
		pong === undefined
			? "ping: no pong within 2000 ms (worker dead or wedged)"
			: `ping: pong in ${pong} ms`,
		`messages before ping: ${seen}`,
		`messages after: ${after || "none"}`,
		`controller state: ${controller.state}`,
		`marker: ${marker}`,
	].join("; ");
}

async function controlledFrame() {
	const frame = document.createElement("iframe");
	frame.src = "/robots.txt";
	const loaded = new Promise((res) => frame.addEventListener("load", res, {once: true}));
	document.body.append(frame);
	await loaded;
	expect(frame.contentWindow!.navigator.serviceWorker.controller).toBeTruthy();
	return frame;
}

it("collapses a burst of requests into one update check: one updates:true, one marker write", async () => {
	const {controller, frame} = await cachingWorker({failingUpdates: true});
	const {messages} = connectPort(controller);
	// The files override makes the update's download succeed (/robots.txt is served 200 by
	// the vitest server): since the no-marker-on-failed-download fix, a download whose
	// /files.json fails never reaches the marker write, and `until` below could not settle.
	await setUpdates("u-sw1-rev-a", "text/plain", 200, {files: JSON.stringify({"robots.txt": "x"})});
	await seedMarker("junk-marker");
	try {
		// Five same-origin fetches at once: each reaches getfile, whose checkCache call is
		// unawaited — the entry guard must collapse them to one check before any await.
		await Promise.all(
			Array.from({length: 5}, (_, i) => frame.contentWindow!.fetch(`/robots.txt?herd=${i}`)),
		);
		await until("the marker update", async () => (await markerText()) === "u-sw1-rev-a");
		// A moment for a duplicate broadcast to arrive, if the guard had let one through.
		await new Promise((res) => setTimeout(res, 300));
		expect(messages.filter((m) => m.code === "updates" && m.updates === true)).toHaveLength(1);
	} finally {
		frame.remove();
	}
}, 20000);

it("a CheckUpdate against an up-to-date marker answers updates:false", async () => {
	await setUpdates("junk-marker");
	const {controller, frame} = await cachingWorker();
	const {port, messages} = connectPort(controller);
	await seedMarker("junk-marker");
	try {
		port.postMessage({code: "CheckUpdate"});
		await until(
			"the updates reply",
			() => messages.some((m) => m.code === "updates"),
			5000,
			() => portDiagnosis(port, messages, controller),
		);
		expect(messages.some((m) => m.code === "updates" && m.updates === true)).toBe(false);
		expect(messages.find((m) => m.code === "updates")!.updates).toBe(false);
	} finally {
		frame.remove();
	}
}, 20000);

// An index.html answer is the SPA fallback, not a new build: broadcasting it would pin a
// stale shell in every client's cache.
it("an index.html answer for /getupdates is not an update: the marker survives", async () => {
	await setUpdates("<html>fallback</html>", "text/html");
	const {controller, frame} = await cachingWorker();
	const {port, messages} = connectPort(controller);
	await seedMarker("junk-marker");
	try {
		port.postMessage({code: "CheckUpdate"});
		await new Promise((res) => setTimeout(res, 1000));
		expect(messages.some((m) => m.code === "updates" && m.updates === true)).toBe(false);
		expect(await markerText()).toBe("junk-marker");
	} finally {
		frame.remove();
	}
}, 20000);

// Regression coverage for the pre-existing non-ok guard: a failed probe changes nothing.
it("a non-ok /getupdates answer is not an update: the marker survives", async () => {
	await setUpdates("gone", "text/plain", 404);
	const {controller, frame} = await cachingWorker();
	const {port, messages} = connectPort(controller);
	await seedMarker("junk-marker");
	try {
		port.postMessage({code: "CheckUpdate"});
		await new Promise((res) => setTimeout(res, 1000));
		expect(messages.some((m) => m.code === "updates" && m.updates === true)).toBe(false);
		expect(await markerText()).toBe("junk-marker");
	} finally {
		frame.remove();
	}
}, 20000);

it("a failing CDN fetch routed through the worker rejects instead of hanging forever", async () => {
	const {controller, frame} = await cachingWorker();
	const {port} = connectPort(controller);
	port.postMessage({code: "canRefresh", host: "127.0.0.1:9"});
	try {
		// A closed port: connection-refused at once; no `ex` param, so no refresh race.
		// The timeout must lose to the fetch's own rejection; ~8s in the hanging world.
		const outcome = await Promise.race([
			frame.contentWindow!.fetch("http://127.0.0.1:9/x.png").then(
				() => "settled" as const,
				() => "rejected" as const,
			),
			new Promise((res) => setTimeout(() => res("timeout"), 8000)),
		]);
		expect(outcome).toBe("rejected");
	} finally {
		frame.remove();
	}
}, 20000);

it("with updates unavailable, the cached app shell is bypassed for network", async () => {
	const {controller, frame} = await cachingWorker();
	const {port, messages} = connectPort(controller);
	controller.postMessage({data: "enabled", code: "setMode"});
	try {
		// A server answering everything with index.html makes the worker treat updates as
		// unavailable; a stale shell seeded afterwards must then never be served.
		await setUpdates("<html>fallback</html>", "text/html");
		port.postMessage({code: "CheckUpdate"});
		await until(
			"the updates reply",
			() => messages.some((m) => m.code === "updates"),
			5000,
			() => portDiagnosis(port, messages, controller),
		);
		await (
			await caches.open("cache")
		).put("/app", new Response("<html>stale shell</html>", {headers: {"x-usw1": "cache-hit"}}));
		const res = await frame.contentWindow!.fetch("/channels/test");
		expect(res.headers.get("x-usw1")).toBeNull();
	} finally {
		controller.postMessage({data: "false", code: "setMode"});
		frame.remove();
	}
}, 20000);

// Pins the no-marker-on-failed-download fix (U-sw1 round 1, M2): a download whose
// /files.json fails must neither write the marker nor broadcast the update — the marker is
// the "an update is ready" signal, and clients acting on it would find a half-empty cache.
it("a failed /files.json download writes no marker and broadcasts nothing", async () => {
	await setUpdates("round1-rev", "text/plain", 200, {filesFail: true});
	const {controller, frame} = await cachingWorker();
	const {port, messages} = connectPort(controller);
	await seedMarker("junk-marker");
	try {
		port.postMessage({code: "CheckUpdate"});
		await new Promise((res) => setTimeout(res, 1500));
		expect(messages.some((m) => m.code === "updates" && m.updates === true)).toBe(false);
		// The failed pass empties the cache by design (deleteoldcache runs before the
		// download), so the seed itself does not survive; the observable is that the new
		// revision was never written as the marker.
		expect(await markerText()).not.toBe("round1-rev");
	} finally {
		frame.remove();
	}
}, 20000);

// Pins the marker-last fix (U-sw1 round 1, M1): at the moment the updates broadcast arrives,
// the downloaded files must already be in the cache. Racy red before the fix (the download's
// puts are unawaited, so the broadcast can beat them); deterministic green after it.
it("the updates broadcast does not precede the download's cache writes", async () => {
	await setUpdates("round1-rev-b", "text/plain", 200, {files: JSON.stringify({"robots.txt": "x"})});
	const {controller, frame} = await cachingWorker();
	const {port, messages} = connectPort(controller);
	await seedMarker("junk-marker");
	try {
		port.postMessage({code: "CheckUpdate"});
		await until(
			"the updates:true broadcast",
			() => messages.some((m) => m.code === "updates" && m.updates === true),
			3000,
			() => portDiagnosis(port, messages, controller),
		);
		expect(await (await caches.open("cache")).match("/robots.txt")).not.toBeNull();
	} finally {
		frame.remove();
	}
}, 20000);

it("until's timeout keeps its own message when the diagnose probe throws", async () => {
	await expect(
		until(
			"x",
			() => false,
			0,
			async () => {
				throw new Error("boom");
			},
		),
	).rejects.toThrow(/timed out waiting for x after \d+ ms; diagnose failed: Error: boom/);
});

it("portDiagnosis ignores a pong that arrived before its ping", async () => {
	const messages = [{code: "pong"}];
	const port = {postMessage() {}} as unknown as MessagePort;
	const controller = {state: "activated"} as unknown as ServiceWorker;
	const out = await portDiagnosis(port, messages, controller);
	expect(out).toContain("ping: no pong within 2000 ms");
	expect(out).toContain("messages before ping: pong");
	expect(out).toContain("messages after: none");
}, 10000);

it("portDiagnosis counts a pong that arrives after its ping", async () => {
	const messages: {code: string}[] = [];
	const port = {postMessage: () => messages.push({code: "pong"})} as unknown as MessagePort;
	const controller = {state: "activated"} as unknown as ServiceWorker;
	const out = await portDiagnosis(port, messages, controller);
	expect(out).toMatch(/ping: pong in \d+ ms/);
	expect(out).toContain("messages before ping: none;");
	expect(out).toContain("messages after: pong");
});

it("portDiagnosis keeps the ping evidence when the marker read fails", async () => {
	const messages: {code: string}[] = [];
	const port = {postMessage: () => messages.push({code: "pong"})} as unknown as MessagePort;
	const controller = {state: "activated"} as unknown as ServiceWorker;
	const spy = vi.spyOn(caches, "open").mockRejectedValue(new Error("nope"));
	try {
		const out = await portDiagnosis(port, messages, controller);
		expect(out).toContain("marker: read failed: Error: nope");
		expect(out).toContain("ping: pong in");
	} finally {
		spy.mockRestore();
	}
});

// --- CDN cache keys, pruning, clear, and port-refresh recovery (TASK-14, TASK-215, TASK-219) ---

async function pingPort(
	port: MessagePort,
	messages: {code: string; count?: number}[],
): Promise<number> {
	const before = messages.length;
	port.postMessage({code: "ping"});
	await until("pong", () => messages.slice(before).some((m) => m.code === "pong"));
	return messages.slice(before).find((m) => m.code === "pong")!.count ?? -1;
}

async function readSwStorage(): Promise<Record<string, number>> {
	const saveCache = await caches.open("save");
	const res = await saveCache.match("/save");
	if (!res) return {};
	return (await res.json()) as Record<string, number>;
}

async function clearAllCaches() {
	for (const name of await caches.keys()) await caches.delete(name);
}

it("CDN cache keys preserve size/variant params while stripping ex/is/hm (TASK-219)", async () => {
	const {controller, frame} = await cachingWorker();
	const {port, messages} = connectPort(controller);
	port.postMessage({code: "canRefresh", host: location.host});
	await pingPort(port, messages);
	try {
		const smallUrl =
			"/emojis/size-test.png?size=32&keep_aspect_ratio=false&animated=true&ex=ffffffffffff&is=1&hm=aaa";
		const largeUrl =
			"/emojis/size-test.png?size=256&keep_aspect_ratio=false&animated=true&ex=ffffffffffff&is=1&hm=bbb";
		const r1 = await frame.contentWindow!.fetch(smallUrl);
		expect(r1.ok).toBe(true);
		const r2 = await frame.contentWindow!.fetch(largeUrl);
		expect(r2.ok).toBe(true);

		const cdn = await caches.open("cdn");
		await until("two sized CDN entries", async () => (await cdn.keys()).length >= 2, 2000);
		const urls = (await cdn.keys()).map((req) => req.url).sort();
		expect(urls).toHaveLength(2);
		for (const u of urls) {
			const parsed = new URL(u);
			expect(parsed.searchParams.has("ex")).toBe(false);
			expect(parsed.searchParams.has("is")).toBe(false);
			expect(parsed.searchParams.has("hm")).toBe(false);
		}
		expect(urls.some((u) => new URL(u).searchParams.get("size") === "32")).toBe(true);
		expect(urls.some((u) => new URL(u).searchParams.get("size") === "256")).toBe(true);

		// Replace the cached bodies with distinct markers and re-fetch with rotated signatures
		// and reordered query params: each size must hit its own cached variant.
		const smallKey = urls.find((u) => new URL(u).searchParams.get("size") === "32")!;
		const largeKey = urls.find((u) => new URL(u).searchParams.get("size") === "256")!;
		await cdn.put(smallKey, new Response("body-32"));
		await cdn.put(largeKey, new Response("body-256"));

		const hitSmall = await frame.contentWindow!.fetch(
			"/emojis/size-test.png?animated=true&keep_aspect_ratio=false&size=32&ex=eeeeeeeeeeee&hm=ccc",
		);
		const hitLarge = await frame.contentWindow!.fetch(
			"/emojis/size-test.png?size=256&animated=true&keep_aspect_ratio=false&ex=dddddddddddd&hm=ddd",
		);
		expect(await hitSmall.text()).toBe("body-32");
		expect(await hitLarge.text()).toBe("body-256");
		expect(await cdn.keys()).toHaveLength(2);
	} finally {
		port.close();
		frame.remove();
		await clearAllCaches();
	}
}, 20000);

it("non-ok CDN responses are not cached in cdn or written to swStorage (TASK-14 / EU-3)", async () => {
	const {controller, frame} = await cachingWorker();
	const {port, messages} = connectPort(controller);
	port.postMessage({code: "canRefresh", host: location.host});
	await pingPort(port, messages);
	try {
		const res = await frame.contentWindow!.fetch("/emojis/404404404404404404.png");
		expect(res.status).toBe(404);
		await new Promise((r) => setTimeout(r, 400));
		const cdn = await caches.open("cdn");
		expect(await cdn.keys()).toEqual([]);
		const saved = await readSwStorage();
		expect(Object.keys(saved).some((k) => k.includes("404404404404404404"))).toBe(false);
	} finally {
		port.close();
		frame.remove();
		await clearAllCaches();
	}
}, 20000);

it("clearCdnCache over the port clears both the cdn cache and swStorage (TASK-14)", async () => {
	const {controller, frame} = await cachingWorker();
	const {port, messages} = connectPort(controller);
	port.postMessage({code: "canRefresh", host: location.host});
	await pingPort(port, messages);
	try {
		const r1 = await frame.contentWindow!.fetch("/emojis/clear-me.png?size=32");
		expect(r1.ok).toBe(true);
		await until(
			"clear-me persisted in swStorage",
			async () => Object.keys(await readSwStorage()).some((k) => k.includes("clear-me.png")),
			3000,
		);

		port.postMessage({code: "clearCdnCache"});
		await until(
			"cdn and swStorage cleared",
			async () => {
				const hasCdn = await caches.has("cdn");
				const saved = await readSwStorage();
				return !hasCdn && Object.keys(saved).length === 0;
			},
			3000,
		);

		// A later CDN fetch must not resurrect cleared keys from in-memory swStorage.
		const r2 = await frame.contentWindow!.fetch("/emojis/after-clear.png?size=32");
		expect(r2.ok).toBe(true);
		await until(
			"after-clear persisted in swStorage",
			async () => Object.keys(await readSwStorage()).some((k) => k.includes("after-clear.png")),
			3000,
		);
		const savedAfter = await readSwStorage();
		expect(Object.keys(savedAfter).some((k) => k.includes("clear-me.png"))).toBe(false);
	} finally {
		port.close();
		frame.remove();
		await clearAllCaches();
	}
}, 20000);

it("pruneCdnCache evicts oldest entries past 100 MB by req.url/Content-Length and prunes swStorage (TASK-14)", async () => {
	await clearAllCaches();
	const oldestKey = `${location.origin}/emojis/oldest.png?size=64`;
	const middleKey = `${location.origin}/emojis/middle.png?size=64`;
	const newestKey = `${location.origin}/emojis/newest.png?size=64`;
	const orphanKey = `${location.origin}/emojis/orphan.png?size=64`;

	const cdn = await caches.open("cdn");
	// 60 MB declared each via Content-Length (1 byte body): 180 MB total -> must evict oldest
	// two entries to stay under 100 MB, leaving only newestKey (60 MB).
	await cdn.put(oldestKey, new Response("a", {headers: {"Content-Length": "60000000"}}));
	await cdn.put(middleKey, new Response("b", {headers: {"Content-Length": "60000000"}}));
	await cdn.put(newestKey, new Response("c", {headers: {"Content-Length": "60000000"}}));

	const save = await caches.open("save");
	await save.put(
		"/save",
		new Response(
			JSON.stringify({
				[oldestKey]: 1000,
				[middleKey]: 2000,
				[newestKey]: 3000,
				[orphanKey]: 9999,
			}),
		),
	);

	try {
		await activated(await SW.register());
		await until(
			"pruneCdnCache reduces cdn to newest entry",
			async () => {
				const keys = (await (await caches.open("cdn")).keys()).map((r) => r.url);
				return keys.length === 1 && keys[0] === newestKey;
			},
			4000,
		);
		await until(
			"swStorage drops evicted and orphan keys",
			async () => {
				const saved = await readSwStorage();
				return Object.keys(saved).length === 1 && saved[newestKey] === 3000;
			},
			3000,
		);
		const remaining = (await (await caches.open("cdn")).keys()).map((r) => r.url);
		expect(remaining).toEqual([newestKey]);
		expect(await readSwStorage()).toEqual({[newestKey]: 3000});
	} finally {
		await clearAllCaches();
	}
}, 20000);

it("pruneCdnCache bounds opaque CDN entries by count, oldest-first (TASK-14)", async () => {
	await clearAllCaches();
	const altHost = location.hostname === "localhost" ? "127.0.0.1" : "localhost";
	// setup.ts stubs window.fetch for cross-origin URLs; a plain iframe has the real browser fetch
	// so `mode: "no-cors"` against the sibling loopback hostname produces a genuine opaque response.
	const probeFrame = document.createElement("iframe");
	probeFrame.src = "/robots.txt";
	await new Promise((res) => {
		probeFrame.addEventListener("load", res, {once: true});
		document.body.append(probeFrame);
	});
	let opaqueProbe: Response;
	try {
		opaqueProbe = await probeFrame.contentWindow!.fetch(
			`http://${altHost}:${location.port}/emojis/opaque.png`,
			{mode: "no-cors"},
		);
		expect(opaqueProbe.type).toBe("opaque");

		// Chromium pads each opaque Cache Storage entry by ~7 MB against origin quota;
		// keeping the cap at 32 bounds padded quota (~224 MB) on real browsers as well as CI.
		const total = 35;
		const cdn = await caches.open("cdn");
		const timestamps: Record<string, number> = {};
		await Promise.all(
			Array.from({length: total}, (_, i) => {
				const key = `http://${altHost}:${location.port}/emojis/opaque-${i}.png`;
				timestamps[key] = 1000 + i;
				return cdn.put(key, opaqueProbe.clone());
			}),
		);
		const save = await caches.open("save");
		await save.put("/save", new Response(JSON.stringify(timestamps)));
	} finally {
		probeFrame.remove();
	}

	try {
		await activated(await SW.register());
		await until(
			"opaque entries bounded to <= 32",
			async () => (await (await caches.open("cdn")).keys()).length <= 32,
			4000,
		);
		const remainingKeys = new Set((await (await caches.open("cdn")).keys()).map((r) => r.url));
		expect(remainingKeys.size).toBe(32);
		// The 3 oldest (0..2) were evicted; the newest (34) survived.
		for (let i = 0; i < 3; i++) {
			expect(remainingKeys.has(`http://${altHost}:${location.port}/emojis/opaque-${i}.png`)).toBe(
				false,
			);
		}
		expect(remainingKeys.has(`http://${altHost}:${location.port}/emojis/opaque-34.png`)).toBe(true);
		const saved = await readSwStorage();
		expect(Object.keys(saved)).toHaveLength(32);
		expect(saved[`http://${altHost}:${location.port}/emojis/opaque-0.png`]).toBeUndefined();
	} finally {
		await clearAllCaches();
	}
}, 20000);

it("when the latest canRefresh tab closes, expired CDN refresh falls back to a remaining live tab (TASK-215)", async () => {
	const {controller, frame} = await cachingWorker();
	const p1 = connectPort(controller);
	const p2 = connectPort(controller);
	const refreshedTarget = new URL("/emojis/refreshed-live.png", location.origin).href;
	let p1RefreshCalls = 0;
	p1.port.onmessage = (e) => {
		p1.messages.push(e.data);
		if (e.data.code === "refreshURL") {
			p1RefreshCalls++;
			p1.port.postMessage({code: "refreshedUrl", oldurl: e.data.url, url: refreshedTarget});
		}
	};
	p1.port.postMessage({code: "canRefresh", host: location.host});
	p2.port.postMessage({code: "canRefresh", host: location.host});
	await pingPort(p2.port, p2.messages);
	// Close the second (most recently registered) tab.
	p2.port.postMessage({code: "close"});
	p2.port.close();
	await until("port count drops to 1", async () => (await pingPort(p1.port, p1.messages)) === 1);

	try {
		const start = Date.now();
		// Original URL returns 404; refreshed URL returns 200.
		const res = await frame.contentWindow!.fetch("/emojis/404404404404404404.png?ex=1&hm=stale");
		const elapsed = Date.now() - start;
		expect(res.status).toBe(200);
		expect(p1RefreshCalls).toBe(1);
		expect(elapsed).toBeLessThan(3000);
	} finally {
		p1.port.close();
		frame.remove();
		await clearAllCaches();
	}
}, 20000);

it("when the active tab closes mid-refresh, the worker retries on another live tab instead of timing out (TASK-215)", async () => {
	const {controller, frame} = await cachingWorker();
	const p1 = connectPort(controller);
	const p2 = connectPort(controller);
	const refreshedTarget = new URL("/emojis/refreshed-retry.png", location.origin).href;
	let p1RefreshCalls = 0;
	let p2RefreshCalls = 0;
	p1.port.onmessage = (e) => {
		p1.messages.push(e.data);
		if (e.data.code === "refreshURL") {
			p1RefreshCalls++;
			p1.port.postMessage({code: "refreshedUrl", oldurl: e.data.url, url: refreshedTarget});
		}
	};
	p2.port.onmessage = (e) => {
		p2.messages.push(e.data);
		if (e.data.code === "refreshURL") {
			p2RefreshCalls++;
			// Die without answering refreshedUrl.
			p2.port.postMessage({code: "close"});
			p2.port.close();
		}
	};
	p1.port.postMessage({code: "canRefresh", host: location.host});
	await pingPort(p1.port, p1.messages);
	p2.port.postMessage({code: "canRefresh", host: location.host});
	await pingPort(p2.port, p2.messages);

	try {
		const start = Date.now();
		const res = await frame.contentWindow!.fetch("/emojis/404404404404404404.png?ex=1&hm=midclose");
		const elapsed = Date.now() - start;
		expect(res.status).toBe(200);
		expect(p2RefreshCalls).toBe(1);
		expect(p1RefreshCalls).toBe(1);
		expect(elapsed).toBeLessThan(3000);
	} finally {
		p1.port.close();
		frame.remove();
		await clearAllCaches();
	}
}, 20000);

it("when the only tab closes mid-refresh, the fetch settles immediately instead of waiting 5 s (TASK-215)", async () => {
	const {controller, frame} = await cachingWorker();
	const p1 = connectPort(controller);
	p1.port.onmessage = (e) => {
		p1.messages.push(e.data);
		if (e.data.code === "refreshURL") {
			p1.port.postMessage({code: "close"});
			p1.port.close();
		}
	};
	p1.port.postMessage({code: "canRefresh", host: location.host});
	await pingPort(p1.port, p1.messages);

	try {
		const start = Date.now();
		const res = await frame.contentWindow!.fetch("/emojis/404404404404404404.png?ex=1&hm=solo");
		const elapsed = Date.now() - start;
		expect(res.status).toBe(404);
		expect(elapsed).toBeLessThan(2500);
	} finally {
		frame.remove();
		await clearAllCaches();
	}
}, 20000);

it("startup with missing /save preserves valid cdn entries under budget instead of wiping them (TASK-14)", async () => {
	await clearAllCaches();
	const key = `${location.origin}/emojis/preserved.png?size=64`;
	const cdn = await caches.open("cdn");
	await cdn.put(key, new Response("kept-body", {headers: {"Content-Length": "9"}}));
	// Intentionally leave /save absent (simulates SW termination before the batched save flushed).
	try {
		await activated(await SW.register());
		await new Promise((r) => setTimeout(r, 400));
		const remaining = (await (await caches.open("cdn")).keys()).map((r) => r.url);
		expect(remaining).toEqual([key]);
	} finally {
		await clearAllCaches();
	}
}, 20000);

it("when the newest tab silently hangs on refreshURL, the worker falls back to another live tab (TASK-215)", async () => {
	const {controller, frame} = await cachingWorker();
	const p1 = connectPort(controller);
	const p2 = connectPort(controller);
	const refreshedTarget = new URL("/emojis/refreshed-fallback.png", location.origin).href;
	let p1RefreshCalls = 0;
	let p2RefreshCalls = 0;
	p1.port.onmessage = (e) => {
		p1.messages.push(e.data);
		if (e.data.code === "refreshURL") {
			p1RefreshCalls++;
			p1.port.postMessage({code: "refreshedUrl", oldurl: e.data.url, url: refreshedTarget});
		}
	};
	p2.port.onmessage = (e) => {
		p2.messages.push(e.data);
		if (e.data.code === "refreshURL") {
			p2RefreshCalls++;
			// Silently hang: neither reply nor close.
		}
	};
	p1.port.postMessage({code: "canRefresh", host: location.host});
	await pingPort(p1.port, p1.messages);
	p2.port.postMessage({code: "canRefresh", host: location.host});
	await pingPort(p2.port, p2.messages);

	try {
		const start = Date.now();
		const res = await frame.contentWindow!.fetch("/emojis/404404404404404404.png?ex=1&hm=hung");
		const elapsed = Date.now() - start;
		expect(res.status).toBe(200);
		expect(p2RefreshCalls).toBe(1);
		expect(p1RefreshCalls).toBe(1);
		expect(elapsed).toBeLessThan(3500);
	} finally {
		p1.port.close();
		p2.port.close();
		frame.remove();
		await clearAllCaches();
	}
}, 20000);

it("concurrent fetches for the same expired CDN URL coalesce into one refreshURL request (TASK-215)", async () => {
	const {controller, frame} = await cachingWorker();
	const p1 = connectPort(controller);
	const refreshedTarget = new URL("/emojis/refreshed-coalesced.png", location.origin).href;
	let refreshCalls = 0;
	p1.port.onmessage = (e) => {
		p1.messages.push(e.data);
		if (e.data.code === "refreshURL") {
			refreshCalls++;
			setTimeout(() => {
				p1.port.postMessage({code: "refreshedUrl", oldurl: e.data.url, url: refreshedTarget});
			}, 150);
		}
	};
	p1.port.postMessage({code: "canRefresh", host: location.host});
	await pingPort(p1.port, p1.messages);

	try {
		const [r1, r2] = await Promise.all([
			frame.contentWindow!.fetch("/emojis/404404404404404404.png?ex=1&hm=coalesce"),
			frame.contentWindow!.fetch("/emojis/404404404404404404.png?ex=1&hm=coalesce"),
		]);
		expect(r1.status).toBe(200);
		expect(r2.status).toBe(200);
		expect(refreshCalls).toBe(1);
	} finally {
		p1.port.close();
		frame.remove();
		await clearAllCaches();
	}
}, 20000);
