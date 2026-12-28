import {afterEach, expect, it, vi} from "vitest";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first), so load that before utils.
await import("./localuser");
const {SW} = await import("./utils/utils");

afterEach(async () => {
	// Undo the test-only /getupdates, CDN, and trace overrides first, so a worker the next test
	// activates fetches the plain fallback answer again.
	await fetch("/__test/sw-updates");
	await fetch("/__test/sw-cdn");
	await fetch("/__test/sw-trace?reset=1");
	await fetch("/__test/sw-precache-probe?reset=1");
	await fetch("/__test/sw-fail");
	await retireWorkers();
	await clearAllCaches();
});

/** Unregisters every worker, once it can no longer write to the caches. An unregistered worker
 * lives on until its pending work is done, so the /save write it batches 250 ms after a CDN put
 * used to land on top of what the next test had seeded (TASK-278). clearCdnCache cancels that
 * write and voids CDN puts still in flight; awaitActivate answers once the clear has finished. */
async function retireWorkers(): Promise<void> {
	for (const registration of await navigator.serviceWorker.getRegistrations()) {
		try {
			const worker = registration.active;
			if (worker) {
				worker.postMessage({code: "clearCdnCache"});
				await waitForWorkerActivate(worker);
			}
		} finally {
			await registration.unregister();
		}
	}
}

// First in the file, so no full worker (a test can unregister its own without retiring it) has
// written to the caches before it.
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
	await expect.poll(async () => await caches.keys(), {timeout: 3000}).toContain("save");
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
	opts: {
		files?: string;
		filesFail?: boolean;
		filesDelayMs?: number;
		redirectAppHtml?: boolean;
	} = {},
) {
	const params = new URLSearchParams({body, type, status: String(status)});
	if (opts.files !== undefined) {
		params.set("files", opts.files);
	}
	if (opts.filesFail) {
		params.set("filesFail", "1");
	}
	if (opts.filesDelayMs !== undefined) {
		params.set("filesDelayMs", String(opts.filesDelayMs));
	}
	if (opts.redirectAppHtml) {
		params.set("redirectAppHtml", "1");
	}
	const res = await fetch(`/__test/sw-updates?${params}`);
	expect(res.ok).toBe(true);
}

/** Waits until the worker's activate-time update check and startup CDN index rebuild settle. */
async function waitForWorkerActivate(worker: ServiceWorker, timeoutMs = 5000): Promise<void> {
	const mc = new MessageChannel();
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		await new Promise<void>((res, rej) => {
			mc.port1.onmessage = () => res();
			timer = setTimeout(
				() =>
					rej(
						new Error(
							`timed out waiting for worker awaitActivate (activateCheck/inFlightCheck/cdnOpChain) after ${timeoutMs} ms; worker state: ${worker.state}`,
						),
					),
				timeoutMs,
			);
			worker.postMessage({code: "awaitActivate"}, [mc.port2]);
		});
	} finally {
		clearTimeout(timer);
		mc.port1.close();
	}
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
	const controller = frame.contentWindow!.navigator.serviceWorker.controller;
	expect(controller).toBeTruthy();
	// The activate-time check fetched /getupdates (in Disabled mode by default, which records
	// the initial revision without writing "cache"); wait for it and startup CDN init to settle
	// before clearing caches and seeding test state.
	await waitForWorkerActivate(controller!);
	for (const name of await caches.keys()) await caches.delete(name);
	return {controller: controller!, frame};
}

function connectPort(controller: ServiceWorker) {
	const mc = new MessageChannel();
	const messages: {
		code: string;
		updates?: boolean;
		count?: number;
		url?: string;
		trace?: string[];
	}[] = [];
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
	pingTimeoutMs = 2000,
): Promise<string> {
	// Only what arrives after the ping counts as its answer; earlier entries are "before".
	const before = messages.length;
	const seen = messages.map((m) => m.code).join(",") || "none";
	const sent = Date.now();
	port.postMessage({code: "ping"});
	let pong: number | undefined;
	while (Date.now() - sent < pingTimeoutMs) {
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
			? `ping: no pong within ${pingTimeoutMs} ms (worker dead or wedged)`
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
	// Post setMode before connectPort so self.onmessage runs setMode before attaching the port
	// (guarantees pingPort's pong observes the new mode).
	controller.postMessage({data: "enabled", code: "setMode"});
	const {port, messages} = connectPort(controller);
	await pingPort(port, messages);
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
		controller.postMessage({data: "disabled", code: "setMode"});
		port.close();
		frame.remove();
		await clearAllCaches();
	}
}, 20000);

it("a CheckUpdate against an up-to-date marker answers updates:false", async () => {
	await setUpdates("junk-marker");
	const {controller, frame} = await cachingWorker();
	controller.postMessage({data: "enabled", code: "setMode"});
	const {port, messages} = connectPort(controller);
	await pingPort(port, messages);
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
		controller.postMessage({data: "disabled", code: "setMode"});
		port.close();
		frame.remove();
		await clearAllCaches();
	}
}, 20000);

// An index.html answer is the SPA fallback, not a new build: broadcasting it would pin a
// stale shell in every client's cache.
it("an index.html answer for /getupdates is not an update: the marker survives", async () => {
	await setUpdates("<html>fallback</html>", "text/html");
	const {controller, frame} = await cachingWorker();
	controller.postMessage({data: "enabled", code: "setMode"});
	const {port, messages} = connectPort(controller);
	await pingPort(port, messages);
	await seedMarker("junk-marker");
	try {
		port.postMessage({code: "CheckUpdate"});
		await until(
			"the updates:false reply",
			() => messages.some((m) => m.code === "updates" && m.updates === false),
			5000,
			() => portDiagnosis(port, messages, controller),
		);
		expect(messages.some((m) => m.code === "updates" && m.updates === true)).toBe(false);
		expect(await markerText()).toBe("junk-marker");
	} finally {
		controller.postMessage({data: "disabled", code: "setMode"});
		port.close();
		frame.remove();
		await clearAllCaches();
	}
}, 20000);

// Regression coverage for the pre-existing non-ok guard: a failed probe changes nothing.
it("a non-ok /getupdates answer is not an update: the marker survives", async () => {
	await setUpdates("gone", "text/plain", 404);
	const {controller, frame} = await cachingWorker();
	controller.postMessage({data: "enabled", code: "setMode"});
	const {port, messages} = connectPort(controller);
	await pingPort(port, messages);
	await seedMarker("junk-marker");
	try {
		port.postMessage({code: "CheckUpdate"});
		await until(
			"the updates:false reply",
			() => messages.some((m) => m.code === "updates" && m.updates === false),
			5000,
			() => portDiagnosis(port, messages, controller),
		);
		expect(messages.some((m) => m.code === "updates" && m.updates === true)).toBe(false);
		expect(await markerText()).toBe("junk-marker");
	} finally {
		controller.postMessage({data: "disabled", code: "setMode"});
		port.close();
		frame.remove();
		await clearAllCaches();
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
	controller.postMessage({data: "enabled", code: "setMode"});
	const {port, messages} = connectPort(controller);
	await pingPort(port, messages);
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
		).put(
			"/app.html",
			new Response("<html>stale shell</html>", {headers: {"x-usw1": "cache-hit"}}),
		);
		const res = await frame.contentWindow!.fetch("/channels/test");
		expect(res.headers.get("x-usw1")).toBeNull();
	} finally {
		controller.postMessage({data: "disabled", code: "setMode"});
		port.close();
		frame.remove();
	}
}, 20000);

// Pins the no-marker-on-failed-download fix (U-sw1 round 1, M2): a download whose
// /files.json fails must neither write the marker nor broadcast the update — the marker is
// the "an update is ready" signal, and clients acting on it would find a half-empty cache.
it("a failed /files.json download writes no marker and broadcasts nothing", async () => {
	await setUpdates("round1-rev", "text/plain", 200, {filesFail: true});
	const {controller, frame} = await cachingWorker();
	controller.postMessage({data: "enabled", code: "setMode"});
	const {port, messages} = connectPort(controller);
	await pingPort(port, messages);
	await seedMarker("junk-marker");
	try {
		port.postMessage({code: "CheckUpdate"});
		await until(
			"the updates:false reply",
			() => messages.some((m) => m.code === "updates" && m.updates === false),
			5000,
			() => portDiagnosis(port, messages, controller),
		);
		expect(messages.some((m) => m.code === "updates" && m.updates === true)).toBe(false);
		// The failed pass empties the cache by design (deleteoldcache runs before the
		// download), so the seed itself does not survive; the observable is that the new
		// revision was never written as the marker.
		expect(await markerText()).not.toBe("round1-rev");
	} finally {
		controller.postMessage({data: "disabled", code: "setMode"});
		port.close();
		frame.remove();
		await clearAllCaches();
	}
}, 20000);

// Pins the marker-last fix (U-sw1 round 1, M1): at the moment the updates broadcast arrives,
// the downloaded files must already be in the cache. Racy red before the fix (the download's
// puts are unawaited, so the broadcast can beat them); deterministic green after it.
it("the updates broadcast does not precede the download's cache writes", async () => {
	await setUpdates("round1-rev-b", "text/plain", 200, {files: JSON.stringify({"robots.txt": "x"})});
	const {controller, frame} = await cachingWorker();
	controller.postMessage({data: "enabled", code: "setMode"});
	const {port, messages} = connectPort(controller);
	await pingPort(port, messages);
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
		controller.postMessage({data: "disabled", code: "setMode"});
		port.close();
		frame.remove();
		await clearAllCaches();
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
	const out = await portDiagnosis(port, messages, controller, 150);
	expect(out).toContain("ping: no pong within 150 ms");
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
	for (const name of await caches.keys()) {
		const cache = await caches.open(name);
		await Promise.all((await cache.keys()).map((k) => cache.delete(k)));
		await caches.delete(name);
	}
}

/** What /save and cdn hold when a wait on the worker's startup indexing times out. `unwanted` is
 * the key startup should have dropped. Keys the test never seeded mean another worker wrote
 * /save (TASK-278). */
async function swStorageDiagnosis(unwanted: string, seeded: string[]): Promise<string> {
	const saved = Object.keys(await readSwStorage());
	const known = new Set(seeded);
	const foreign = saved.filter((key) => !known.has(key));
	const cdnCount = (await (await caches.open("cdn")).keys()).length;
	return [
		`/save entries: ${saved.length}`,
		`${unwanted} still there: ${saved.includes(unwanted) ? "yes" : "no"}`,
		`keys the test did not seed: ${foreign.join(", ") || "none"}`,
		`cdn entries: ${cdnCount}`,
	].join("; ");
}

it("swStorageDiagnosis reports the entry count, the orphan and foreign keys (TASK-278)", async () => {
	await clearAllCaches();
	try {
		const save = await caches.open("save");
		await save.put("/save", new Response(JSON.stringify({kept: 1, orphan: 2, stranger: 3})));
		await (await caches.open("cdn")).put("/emojis/kept.png", new Response("x"));
		const out = await swStorageDiagnosis("orphan", ["kept", "orphan"]);
		expect(out).toBe(
			"/save entries: 3; orphan still there: yes; keys the test did not seed: stranger; cdn entries: 1",
		);
		await save.put("/save", new Response(JSON.stringify({kept: 1})));
		expect(await swStorageDiagnosis("orphan", ["kept", "orphan"])).toBe(
			"/save entries: 1; orphan still there: no; keys the test did not seed: none; cdn entries: 1",
		);
	} finally {
		await clearAllCaches();
	}
});

it("a retired worker does not write its batched /save over what the next test seeds (TASK-278)", async () => {
	const {controller, frame} = await cachingWorker();
	const {port, messages} = connectPort(controller);
	try {
		port.postMessage({code: "canRefresh", host: location.host});
		await pingPort(port, messages);
		// Caching this schedules a /save write 250 ms out.
		await frame.contentWindow!.fetch("/emojis/retired-worker.png");
		await until("retired-worker cached", async () =>
			Boolean(await (await caches.open("cdn")).match("/emojis/retired-worker.png")),
		);
	} finally {
		port.close();
		frame.remove();
	}
	await retireWorkers();
	await clearAllCaches();
	try {
		const save = await caches.open("save");
		await save.put("/save", new Response(JSON.stringify({"next-test-seed": 1})));
		// Well past the 250 ms batch, so a surviving write would have landed.
		await new Promise((res) => setTimeout(res, 700));
		expect(await readSwStorage()).toEqual({"next-test-seed": 1});
	} finally {
		await clearAllCaches();
	}
}, 20000);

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

it("startup CDN eviction evicts oldest entries past 100 MB by req.url/Content-Length and prunes swStorage (TASK-14)", async () => {
	await clearAllCaches();
	const oldestKey = `${location.origin}/emojis/oldest.png?size=64`;
	const middleKey = `${location.origin}/emojis/middle.png?size=64`;
	const newestKey = `${location.origin}/emojis/newest.png?size=64`;
	const orphanKey = `${location.origin}/emojis/orphan.png?size=64`;

	try {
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
			() => swStorageDiagnosis(orphanKey, [oldestKey, middleKey, newestKey, orphanKey]),
		);
		const remaining = (await (await caches.open("cdn")).keys()).map((r) => r.url);
		expect(remaining).toEqual([newestKey]);
		expect(await readSwStorage()).toEqual({[newestKey]: 3000});
	} finally {
		await clearAllCaches();
	}
}, 20000);

async function expectedOpaqueCap(): Promise<number> {
	const defaultCap = 64;
	if (typeof navigator.storage?.estimate === "function") {
		const {quota} = await navigator.storage.estimate();
		if (typeof quota === "number" && Number.isFinite(quota) && quota > 0) {
			return Math.max(0, Math.min(defaultCap, Math.floor((quota * 0.25) / 7_000_000)));
		}
	}
	return defaultCap;
}

// Chromium pads each opaque response it stores by a random amount (0 to ~14.8 MB measured), drawn
// per network fetch and shared by every clone. 67 clones of an unlucky one need ~990 MB, about what
// a headless context allows (~890-1030 MB measured on one machine), so tests clone one measured to
// be small (TASK-258), or else the smallest of 40: a CI run drew 40 from 3.1 to 14.6 MB (TASK-290).
// Call this before a worker caches the probe URL: a cached answer never draws again.
const LIGHT_PROBE_PADDING_BYTES = 3_000_000;

async function fetchLightOpaque(fetchOpaque: () => Promise<Response>): Promise<Response> {
	const name = "opaque-padding-scratch";
	const usage = async () => (await navigator.storage.estimate()).usage ?? 0;
	const costs: number[] = [];
	let lightest: {res: Response; cost: number} | undefined;
	try {
		const scratch = await caches.open(name);
		// About one draw in five is light, so this rarely takes many.
		for (let i = 0; i < 40; i++) {
			const res = await fetchOpaque();
			const before = await usage();
			await scratch.put("/padding", res.clone());
			const cost = (await usage()) - before;
			await scratch.delete("/padding");
			costs.push(cost);
			if (cost > 0 && cost < (lightest?.cost ?? Infinity)) lightest = {res, cost};
			if (lightest && lightest.cost <= LIGHT_PROBE_PADDING_BYTES) break;
		}
	} finally {
		await caches.delete(name);
	}
	if (lightest) return lightest.res;
	throw new Error(`no opaque response had a measurable cost: ${costs.join(", ")}`);
}

async function withOpaqueProbe<T>(
	altHost: string,
	fn: (probe: Response) => Promise<T>,
): Promise<T> {
	// setup.ts stubs window.fetch for cross-origin URLs; a plain iframe has the real browser fetch
	// so `mode: "no-cors"` against the sibling loopback hostname produces a genuine opaque response.
	// Keep the iframe attached while callers clone() the opaque Response.
	const probeFrame = document.createElement("iframe");
	probeFrame.src = "/robots.txt";
	await new Promise((res) => {
		probeFrame.addEventListener("load", res, {once: true});
		document.body.append(probeFrame);
	});
	try {
		const probe = await fetchLightOpaque(() =>
			probeFrame.contentWindow!.fetch(`http://${altHost}:${location.port}/emojis/opaque.png`, {
				mode: "no-cors",
			}),
		);
		expect(probe.type).toBe("opaque");
		return await fn(probe);
	} finally {
		probeFrame.remove();
	}
}

it("startup CDN eviction bounds opaque CDN entries by a quota-derived working-set cap, oldest-first (TASK-14)", async () => {
	await clearAllCaches();
	const altHost = location.hostname === "localhost" ? "127.0.0.1" : "localhost";
	const cap = await expectedOpaqueCap();
	expect(cap).toBeGreaterThan(0);

	const total = cap + 3;
	try {
		const cdn = await caches.open("cdn");
		const timestamps: Record<string, number> = {};
		await withOpaqueProbe(altHost, async (opaqueProbe) => {
			await Promise.all(
				Array.from({length: total}, (_, i) => {
					const key = `http://${altHost}:${location.port}/emojis/opaque-${i}.png`;
					timestamps[key] = 1000 + i;
					return cdn.put(key, opaqueProbe.clone());
				}),
			);
		});
		const save = await caches.open("save");
		await save.put("/save", new Response(JSON.stringify(timestamps)));

		await activated(await SW.register());
		await until(
			`opaque entries bounded to <= ${cap}`,
			async () => (await (await caches.open("cdn")).keys()).length <= cap,
			5000,
		);
		const remainingKeys = new Set((await (await caches.open("cdn")).keys()).map((r) => r.url));
		expect(remainingKeys.size).toBe(cap);
		// The 3 oldest (0..2) were evicted; the newest (total - 1) survived.
		for (let i = 0; i < 3; i++) {
			expect(remainingKeys.has(`http://${altHost}:${location.port}/emojis/opaque-${i}.png`)).toBe(
				false,
			);
		}
		expect(
			remainingKeys.has(`http://${altHost}:${location.port}/emojis/opaque-${total - 1}.png`),
		).toBe(true);
		await until(
			"swStorage drops evicted opaque keys",
			async () => Object.keys(await readSwStorage()).length === cap,
			3000,
			() =>
				swStorageDiagnosis(
					`http://${altHost}:${location.port}/emojis/opaque-0.png`,
					Object.keys(timestamps),
				),
		);
		const saved = await readSwStorage();
		expect(Object.keys(saved)).toHaveLength(cap);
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
	try {
		const cdn = await caches.open("cdn");
		await cdn.put(key, new Response("kept-body", {headers: {"Content-Length": "9"}}));
		// Intentionally leave /save absent (simulates SW termination before the batched save flushed).
		const reg = await SW.register();
		await activated(reg);
		await waitForWorkerActivate(reg.active!);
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

it("opaque onFetch puts past the cap evict LRU via in-memory index without rescanning the cache (TASK-14)", async () => {
	await clearAllCaches();
	const altHost = location.hostname === "localhost" ? "127.0.0.1" : "localhost";
	const altHostPort = `${altHost}:${location.port}`;
	const cap = await expectedOpaqueCap();
	expect(cap).toBeGreaterThan(0);

	let frame: HTMLIFrameElement | undefined;
	let port: MessagePort | undefined;
	try {
		// Seed the cache at exact cap BEFORE registering the worker so initCdnStorage indexes them once.
		const cdn = await caches.open("cdn");
		const timestamps: Record<string, number> = {};
		await withOpaqueProbe(altHost, async (opaqueProbe) => {
			await Promise.all(
				Array.from({length: cap}, (_, i) => {
					const key = `http://${altHostPort}/emojis/live-opaque-${i}.png`;
					timestamps[key] = 1000 + i;
					return cdn.put(key, opaqueProbe.clone());
				}),
			);
		});
		const save = await caches.open("save");
		// Seed an orphan key in /save (absent from cdn) so polling for its removal proves
		// initCdnStorage -> rebuildCdnIndexNow finished scanning cdn before we inject the sentinel.
		const startupOrphan = `http://${altHostPort}/emojis/startup-orphan.png`;
		timestamps[startupOrphan] = 99999;
		await save.put("/save", new Response(JSON.stringify(timestamps)));

		await activated(await SW.register());
		frame = document.createElement("iframe");
		frame.src = "/robots.txt";
		await new Promise((res) => {
			frame!.addEventListener("load", res, {once: true});
			document.body.append(frame!);
		});
		const controller = frame.contentWindow!.navigator.serviceWorker.controller!;
		const connected = connectPort(controller);
		port = connected.port;
		const {messages} = connected;
		port.postMessage({code: "canRefresh", host: altHostPort});
		await pingPort(port, messages);
		await until(
			"startup finished indexing and pruned orphan",
			async () => {
				const saved = await readSwStorage();
				return !(startupOrphan in saved) && Object.keys(saved).length === cap;
			},
			5000,
			() => swStorageDiagnosis(startupOrphan, Object.keys(timestamps)),
		);

		// Inject an unindexed opaque sentinel directly into Cache Storage AFTER startup (timestamp 0).
		// A full-cache rescan (c.keys()) would see it as oldest (timestamp 0) and evict it; O(1)
		// in-memory LRU eviction never rescans c.keys(), so this sentinel stays untouched.
		const unindexedSentinel = `http://${altHostPort}/emojis/unindexed-sentinel.png`;
		// Copied from a stored entry: fetching one here would go through the worker, which would cache
		// it and evict live-opaque-0 before the touch below.
		const stored = await cdn.match(`http://${altHostPort}/emojis/live-opaque-${cap - 1}.png`);
		expect(stored?.type).toBe("opaque");
		await cdn.put(unindexedSentinel, stored!);

		// Touch live-opaque-0 via cache hit so live-opaque-1 becomes the oldest indexed entry.
		const hit = await frame.contentWindow!.fetch(`http://${altHostPort}/emojis/live-opaque-0.png`, {
			mode: "no-cors",
		});
		expect(hit.type).toBe("opaque");

		// Fetch a new cross-origin opaque image through onFetch: must evict live-opaque-1 (LRU)
		// without rescanning the cache (so unindexedSentinel survives).
		const freshUrl = `http://${altHostPort}/emojis/live-opaque-new.png`;
		const fresh = await frame.contentWindow!.fetch(freshUrl, {mode: "no-cors"});
		expect(fresh.type).toBe("opaque");

		await until(
			"fresh opaque entry cached and live-opaque-1 evicted",
			async () => {
				const keys = new Set((await (await caches.open("cdn")).keys()).map((r) => r.url));
				return keys.has(freshUrl) && !keys.has(`http://${altHostPort}/emojis/live-opaque-1.png`);
			},
			4000,
		);
		const finalKeys = new Set((await (await caches.open("cdn")).keys()).map((r) => r.url));
		expect(finalKeys.has(`http://${altHostPort}/emojis/live-opaque-0.png`)).toBe(true);
		expect(finalKeys.has(`http://${altHostPort}/emojis/live-opaque-1.png`)).toBe(false);
		expect(finalKeys.has(freshUrl)).toBe(true);
		expect(finalKeys.has(unindexedSentinel)).toBe(true);
	} finally {
		port?.close();
		frame?.remove();
		await clearAllCaches();
	}
}, 20000);

it("non-GET and Range requests bypass the CDN cache (TASK-14 / EU-3)", async () => {
	const {controller, frame} = await cachingWorker();
	const {port, messages} = connectPort(controller);
	port.postMessage({code: "canRefresh", host: location.host});
	await pingPort(port, messages);
	try {
		const r1 = await frame.contentWindow!.fetch("/emojis/bypass-test.png");
		expect(r1.status).toBe(200);
		const cdn = await caches.open("cdn");
		const key = `${location.origin}/emojis/bypass-test.png`;
		await until("bypass-test cached", async () => Boolean(await cdn.match(key)), 2000);
		await cdn.put(key, new Response("cached-get-body"));

		// Non-GET must NOT receive the cached GET response.
		const postRes = await frame.contentWindow!.fetch("/emojis/bypass-test.png", {method: "POST"});
		expect(postRes.status).toBe(200);
		expect(await postRes.text()).toBe("network-POST");

		// Range request must NOT receive the cached full 200 and must NOT overwrite the cache.
		const rangeRes = await frame.contentWindow!.fetch("/emojis/bypass-test.png", {
			headers: {Range: "bytes=0-3"},
		});
		expect(rangeRes.status).toBe(206);
		expect(await (await cdn.match(key))!.text()).toBe("cached-get-body");

		// Uncached Range request must NOT write to the CDN cache.
		const uncachedRange = await frame.contentWindow!.fetch("/emojis/uncached-range.png", {
			headers: {Range: "bytes=0-3"},
		});
		expect(uncachedRange.status).toBe(206);
		await new Promise((r) => setTimeout(r, 350));
		expect(await cdn.match(`${location.origin}/emojis/uncached-range.png`)).toBeUndefined();
	} finally {
		port.close();
		frame.remove();
		await clearAllCaches();
	}
}, 20000);

it("206 Partial Content responses are not cached in cdn (TASK-14 / EU-3)", async () => {
	const {controller, frame} = await cachingWorker();
	const {port, messages} = connectPort(controller);
	port.postMessage({code: "canRefresh", host: location.host});
	await pingPort(port, messages);
	await fetch("/__test/sw-cdn?path=/emojis/partial-206.png&status=206");
	try {
		const res = await frame.contentWindow!.fetch("/emojis/partial-206.png");
		expect(res.status).toBe(206);
		await new Promise((r) => setTimeout(r, 350));
		const cdn = await caches.open("cdn");
		expect(await cdn.keys()).toEqual([]);
	} finally {
		port.close();
		frame.remove();
		await clearAllCaches();
	}
}, 20000);

it("Content-Encoding compressed responses are sized by decoded blob bytes, not encoded Content-Length (TASK-14)", async () => {
	await clearAllCaches();
	const compressedKey = `${location.origin}/emojis/compressed-old.png`;
	const largeKey = `${location.origin}/emojis/large-new.png`;
	try {
		const cdn = await caches.open("cdn");
		// Declared Content-Length is 10 bytes (encoded), but decoded body is 2000 bytes.
		// Together with largeKey (99,999,000 bytes): 10 + 99,999,000 <= 100 MB, whereas
		// 2,000 + 99,999,000 = 100,001,000 > 100 MB, so compressedKey must be evicted.
		await cdn.put(
			compressedKey,
			new Response("x".repeat(2000), {
				headers: {"Content-Encoding": "gzip", "Content-Length": "10"},
			}),
		);
		await cdn.put(largeKey, new Response("a", {headers: {"Content-Length": "99999000"}}));
		const save = await caches.open("save");
		await save.put(
			"/save",
			new Response(JSON.stringify({[compressedKey]: 1000, [largeKey]: 2000})),
		);

		await activated(await SW.register());
		await until(
			"compressed entry evicted using decoded byte size",
			async () => {
				const keys = (await (await caches.open("cdn")).keys()).map((r) => r.url);
				return keys.length === 1 && keys[0] === largeKey;
			},
			4000,
		);
		expect((await (await caches.open("cdn")).keys()).map((r) => r.url)).toEqual([largeKey]);
	} finally {
		await clearAllCaches();
	}
}, 20000);

it("entries with Content-Length over 100 MB are evicted at startup and never retained (TASK-14)", async () => {
	await clearAllCaches();
	const hugeKey = `${location.origin}/emojis/over-100mb.png`;
	try {
		const cdn = await caches.open("cdn");
		await cdn.put(hugeKey, new Response("x", {headers: {"Content-Length": "100000001"}}));
		const save = await caches.open("save");
		await save.put("/save", new Response(JSON.stringify({[hugeKey]: 5000})));
		await activated(await SW.register());
		await until(
			"over-100MB entry evicted",
			async () => (await (await caches.open("cdn")).keys()).length === 0,
			4000,
		);
		await until(
			"over-100MB key pruned from swStorage",
			async () => Object.keys(await readSwStorage()).length === 0,
			3000,
			() => swStorageDiagnosis(hugeKey, [hugeKey]),
		);
		expect(await readSwStorage()).toEqual({});
	} finally {
		await clearAllCaches();
	}
}, 20000);

it("a CDN fetch that started before clearCdnCache does not populate cdn after the clear (TASK-14)", async () => {
	const {controller, frame} = await cachingWorker();
	const {port, messages} = connectPort(controller);
	port.postMessage({code: "canRefresh", host: location.host});
	await pingPort(port, messages);
	await fetch("/__test/sw-cdn?path=/emojis/slow-before-clear.png&status=200&delayMs=600");
	try {
		const pendingFetch = frame.contentWindow!.fetch("/emojis/slow-before-clear.png");
		await new Promise((r) => setTimeout(r, 150));
		port.postMessage({code: "clearCdnCache"});
		await pingPort(port, messages);

		const res = await pendingFetch;
		expect(res.status).toBe(200);
		await new Promise((r) => setTimeout(r, 350));
		const cdn = await caches.open("cdn");
		expect(await cdn.keys()).toEqual([]);
		expect(await readSwStorage()).toEqual({});
	} finally {
		port.close();
		frame.remove();
		await clearAllCaches();
	}
}, 20000);

it("self-level message clearCdnCache clears both cdn and swStorage (TASK-14)", async () => {
	const {controller, frame} = await cachingWorker();
	const {port, messages} = connectPort(controller);
	port.postMessage({code: "canRefresh", host: location.host});
	await pingPort(port, messages);
	try {
		const r1 = await frame.contentWindow!.fetch("/emojis/self-clear.png");
		expect(r1.status).toBe(200);
		await until(
			"self-clear cached and saved",
			async () => Object.keys(await readSwStorage()).some((k) => k.includes("self-clear.png")),
			3000,
		);

		controller.postMessage({code: "clearCdnCache"});
		await until(
			"self-level clearCdnCache clears cdn and swStorage",
			async () => !(await caches.has("cdn")) && Object.keys(await readSwStorage()).length === 0,
			3000,
		);
	} finally {
		port.close();
		frame.remove();
		await clearAllCaches();
	}
}, 20000);

// --- TASK-42 (EU-1, EU-2, EU-6, Disabled mode, HTML precache keys), TASK-40(a), PR #302 lows ---

it("dev API trace intercept forwards POST once without re-sending and delivers _trace (TASK-42 EU-2)", async () => {
	const {controller, frame} = await cachingWorker();
	const {port, messages} = connectPort(controller);
	port.postMessage({code: "apiUrls", hosts: [location.host]});
	await pingPort(port, messages);
	try {
		const res = await frame.contentWindow!.fetch("/__test/sw-trace-target", {
			method: "POST",
			headers: {"Content-Type": "application/json"},
			body: JSON.stringify({hello: "world"}),
		});
		expect(res.status).toBe(200);
		expect((await res.json()).ok).toBe(true);
		await until("trace message delivered", () => messages.some((m) => m.code === "trace"), 2000);
		expect(messages.find((m) => m.code === "trace")!.trace).toEqual(["t1", "t2"]);
		const countRes = await fetch("/__test/sw-trace");
		expect((await countRes.json()).hits).toBe(1);
	} finally {
		port.postMessage({code: "apiUrls"});
		port.close();
		frame.remove();
		await clearAllCaches();
	}
}, 20000);

it("Disabled mode passes through to network instead of serving cached app files (TASK-42)", async () => {
	await setUpdates("disabled-mode-rev", "text/plain", 200, {files: JSON.stringify({})});
	const {controller, frame} = await cachingWorker();
	await seedMarker("disabled-mode-rev");
	controller.postMessage({data: "disabled", code: "setMode"});
	const {port, messages} = connectPort(controller);
	await pingPort(port, messages);
	await (
		await caches.open("cache")
	).put("/robots.txt", new Response("stale-cached-body", {headers: {"x-disabled-cache": "hit"}}));
	try {
		const res = await frame.contentWindow!.fetch("/robots.txt");
		expect(res.ok).toBe(true);
		expect(res.headers.get("x-disabled-cache")).toBeNull();
	} finally {
		port.close();
		frame.remove();
		await clearAllCaches();
	}
}, 20000);

it("client routes hit precached /*.html cache entries (TASK-42)", async () => {
	await setUpdates("precache-routes-rev", "text/plain", 200, {files: JSON.stringify({})});
	const {controller, frame} = await cachingWorker();
	await seedMarker("precache-routes-rev");
	controller.postMessage({data: "enabled", code: "setMode"});
	const {port, messages} = connectPort(controller);
	await pingPort(port, messages);
	const cache = await caches.open("cache");
	await cache.put("/app.html", new Response("cached-app", {headers: {"x-precache": "app"}}));
	await cache.put("/index.html", new Response("cached-index", {headers: {"x-precache": "index"}}));
	await cache.put(
		"/invite.html",
		new Response("cached-invite", {headers: {"x-precache": "invite"}}),
	);
	await cache.put(
		"/template.html",
		new Response("cached-template", {headers: {"x-precache": "template"}}),
	);
	try {
		const appRes = await frame.contentWindow!.fetch("/channels/123/456");
		const indexRes = await frame.contentWindow!.fetch("/");
		const inviteRes = await frame.contentWindow!.fetch("/invite/abc");
		const templateRes = await frame.contentWindow!.fetch("/template/xyz");
		expect(appRes.headers.get("x-precache")).toBe("app");
		expect(indexRes.headers.get("x-precache")).toBe("index");
		expect(inviteRes.headers.get("x-precache")).toBe("invite");
		expect(templateRes.headers.get("x-precache")).toBe("template");
	} finally {
		controller.postMessage({data: "disabled", code: "setMode"});
		port.close();
		frame.remove();
		await clearAllCaches();
	}
}, 20000);

it("the server's own pages never come from the worker's cache (TASK-322)", async () => {
	await setUpdates("server-pages-rev", "text/plain", 200, {files: JSON.stringify({})});
	const {controller, frame} = await cachingWorker();
	await seedMarker("server-pages-rev");
	controller.postMessage({data: "enabled", code: "setMode"});
	const {port, messages} = connectPort(controller);
	await pingPort(port, messages);
	const cache = await caches.open("cache");
	const stale = () => new Response("stale", {headers: {"x-precache": "stale"}});
	for (const path of ["/rules", "/privacy", "/rules/more", "/rulesx"]) {
		await cache.put(path, stale());
	}
	try {
		const from = async (path: string) =>
			(await frame.contentWindow!.fetch(path)).headers.get("x-precache");
		expect(await from("/rules")).toBeNull();
		expect(await from("/privacy")).toBeNull();
		// Exact paths only: their neighbours are the client's, and still cached.
		expect(await from("/rules/more")).toBe("stale");
		expect(await from("/rulesx")).toBe("stale");
	} finally {
		controller.postMessage({data: "disabled", code: "setMode"});
		port.close();
		frame.remove();
		await clearAllCaches();
	}
}, 20000);

it("persisted SW mode survives a worker restart without re-sending setMode (TASK-42 EU-1)", async () => {
	await setUpdates("persist-mode-rev", "text/plain", 200, {files: JSON.stringify({})});
	const {controller: c1, frame: f1} = await cachingWorker();
	await seedMarker("persist-mode-rev");
	c1.postMessage({data: "enabled", code: "setMode"});
	const p1 = connectPort(c1);
	await pingPort(p1.port, p1.messages);
	await until(
		"persisted /mode entry in save cache",
		async () => {
			const save = await caches.open("save");
			const res = await save.match("/mode");
			return (await res?.text()) === "enabled";
		},
		2000,
	);
	p1.port.close();
	f1.remove();
	for (const registration of await navigator.serviceWorker.getRegistrations()) {
		await registration.unregister();
	}

	// Register a fresh worker WITHOUT clearing caches or re-sending setMode.
	const reg2 = await SW.register();
	expect(reg2.installing).toBeTruthy();
	await activated(reg2);
	const f2 = await controlledFrame();
	await seedMarker("persist-mode-rev");
	await (
		await caches.open("cache")
	).put("/robots.txt", new Response("persisted-cache", {headers: {"x-persisted-mode": "hit"}}));
	try {
		const res = await f2.contentWindow!.fetch("/robots.txt");
		expect(res.headers.get("x-persisted-mode")).toBe("hit");
	} finally {
		f2.remove();
		await clearAllCaches();
	}
}, 20000);

it("SW.postMessage stops waiting after a failed SW.start instead of polling forever (TASK-42 EU-6)", async () => {
	const {getLocalSettings, setLocalSettings, ServiceWorkerMode} =
		await import("./utils/storage/localSettings");
	const beforeSettings = getLocalSettings();
	const beforePort = SW.port;
	const beforeWorker = SW.worker;
	const registerSpy = vi.spyOn(SW, "register").mockRejectedValue(new Error("no module sw"));
	const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
	try {
		setLocalSettings({...beforeSettings, serviceWorkerMode: ServiceWorkerMode.Enabled});
		SW.port = undefined;
		SW.worker = undefined;
		await SW.start();
		const outcome = await Promise.race([
			SW.postMessage({code: "ping"}).then(() => "returned"),
			new Promise((res) => setTimeout(() => res("still polling"), 500)),
		]);
		expect(outcome).toBe("returned");
	} finally {
		registerSpy.mockRestore();
		errorSpy.mockRestore();
		SW.port = beforePort;
		SW.worker = beforeWorker;
		setLocalSettings(beforeSettings);
	}
});

it("SW.start resolves promptly when registration exposes no worker (TASK-42 EU-6)", async () => {
	const {getLocalSettings, setLocalSettings, ServiceWorkerMode} =
		await import("./utils/storage/localSettings");
	const beforeSettings = getLocalSettings();
	const beforePort = SW.port;
	const beforeWorker = SW.worker;
	const registerSpy = vi.spyOn(SW, "register").mockResolvedValue({
		installing: null,
		waiting: null,
		active: null,
	} as ServiceWorkerRegistration);
	try {
		setLocalSettings({...beforeSettings, serviceWorkerMode: ServiceWorkerMode.Enabled});
		SW.port = undefined;
		SW.worker = undefined;
		const outcome = await Promise.race([
			SW.start().then(() => "resolved"),
			new Promise((res) => setTimeout(() => res("hung"), 500)),
		]);
		expect(outcome).toBe("resolved");
		expect(SW.port).toBeUndefined();
	} finally {
		registerSpy.mockRestore();
		SW.port = beforePort;
		SW.worker = beforeWorker;
		setLocalSettings(beforeSettings);
	}
});

it("SW.checkUpdates resolves unavailable when undelivered and unregisters its listener on reply (TASK-42 EU-6, PR #311 low)", async () => {
	const {getLocalSettings, setLocalSettings, ServiceWorkerMode} =
		await import("./utils/storage/localSettings");
	const beforeSettings = getLocalSettings();
	expect(beforeSettings.serviceWorkerMode).toBe(ServiceWorkerMode.Unregistered);
	const beforePort = SW.port;
	const beforeNeedsUpdate = SW.needsUpdate;
	const listenersBefore = SW.eventListeners.get("updates")?.size ?? 0;
	try {
		SW.port = undefined;
		SW.needsUpdate = false;
		const defaultOutcome = await Promise.race([
			SW.checkUpdates(),
			new Promise((res) => setTimeout(() => res("hung"), 500)),
		]);
		expect(defaultOutcome).toBe("unavailable");
		expect(SW.eventListeners.get("updates")?.size ?? 0).toBe(listenersBefore);

		// Enabled mode without an active port (e.g. failed registration) also resolves "unavailable".
		setLocalSettings({...beforeSettings, serviceWorkerMode: ServiceWorkerMode.Enabled});
		const noPortOutcome = await Promise.race([
			SW.checkUpdates(),
			new Promise((res) => setTimeout(() => res("hung"), 500)),
		]);
		expect(noPortOutcome).toBe("unavailable");
		expect(SW.eventListeners.get("updates")?.size ?? 0).toBe(listenersBefore);

		// With an active port that answers updates:false, the listener must be removed after reply.
		const fakePort = {
			postMessage: () => {
				queueMicrotask(() => {
					void SW.handleMessage({code: "updates", updates: false});
				});
			},
		} as unknown as MessagePort;
		SW.port = fakePort;
		const liveOutcome = await SW.checkUpdates();
		expect(liveOutcome).toBe("upToDate");
		expect(SW.eventListeners.get("updates")?.size ?? 0).toBe(listenersBefore);

		// And updates:true resolves "updated".
		SW.port = {
			postMessage: () => {
				queueMicrotask(() => {
					void SW.handleMessage({code: "updates", updates: true});
				});
			},
		} as unknown as MessagePort;
		expect(await SW.checkUpdates()).toBe("updated");
		expect(SW.eventListeners.get("updates")?.size ?? 0).toBe(listenersBefore);
	} finally {
		SW.port = beforePort;
		SW.needsUpdate = beforeNeedsUpdate;
		setLocalSettings(beforeSettings);
	}
});

it("SW.isValid resolves false in default mode without leaking a listener (TASK-42 EU-6)", async () => {
	const {getLocalSettings, ServiceWorkerMode} = await import("./utils/storage/localSettings");
	expect(getLocalSettings().serviceWorkerMode).toBe(ServiceWorkerMode.Unregistered);
	const beforePort = SW.port;
	const listenersBefore = SW.eventListeners.get("isValid")?.size ?? 0;
	try {
		SW.port = undefined;
		const outcome = await Promise.race([
			SW.isValid(`${location.origin}/channels/@me`),
			new Promise((res) => setTimeout(() => res("hung"), 500)),
		]);
		expect(outcome).toBe(false);
		expect(SW.eventListeners.get("isValid")?.size ?? 0).toBe(listenersBefore);
	} finally {
		SW.port = beforePort;
	}
});

it("CheckUpdate joins an already in-flight checkCache instead of starting a second download (TASK-40)", async () => {
	const {controller, frame} = await cachingWorker({failingUpdates: true});
	controller.postMessage({data: "enabled", code: "setMode"});
	const {port, messages} = connectPort(controller);
	await pingPort(port, messages);
	await setUpdates("concurrent-rev", "text/plain", 200, {
		files: JSON.stringify({"robots.txt": "x"}),
		filesDelayMs: 400,
	});
	await seedMarker("old-marker");
	try {
		const req = frame.contentWindow!.fetch("/robots.txt?trigger=1");
		await new Promise((r) => setTimeout(r, 120));
		port.postMessage({code: "CheckUpdate"});
		await req;
		await until(
			"marker updated to concurrent-rev",
			async () => (await markerText()) === "concurrent-rev",
		);
		await new Promise((r) => setTimeout(r, 500));
		const countRes = await fetch("/__test/sw-updates?count=1");
		expect((await countRes.json()).filesHits).toBe(1);
		expect(messages.filter((m) => m.code === "updates" && m.updates === true)).toHaveLength(1);
	} finally {
		controller.postMessage({data: "disabled", code: "setMode"});
		port.close();
		frame.remove();
		await clearAllCaches();
	}
}, 20000);

it("cantRefresh removes a tab port from rMap without closing the port (PR #302 low)", async () => {
	const {controller, frame} = await cachingWorker();
	const p1 = connectPort(controller);
	const p2 = connectPort(controller);
	const refreshedTarget = new URL("/emojis/refreshed-cant.png", location.origin).href;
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
		}
	};
	p1.port.postMessage({code: "canRefresh", host: location.host});
	await pingPort(p1.port, p1.messages);
	p2.port.postMessage({code: "canRefresh", host: location.host});
	await pingPort(p2.port, p2.messages);
	// Detach p2's refresh capability while leaving p2's port open.
	p2.port.postMessage({code: "cantRefresh", host: location.host});
	await pingPort(p2.port, p2.messages);

	try {
		const start = Date.now();
		const res = await frame.contentWindow!.fetch("/emojis/404404404404404404.png?ex=1&hm=cant");
		const elapsed = Date.now() - start;
		expect(res.status).toBe(200);
		expect(p2RefreshCalls).toBe(0);
		expect(p1RefreshCalls).toBe(1);
		expect(elapsed).toBeLessThan(1200);
	} finally {
		p1.port.close();
		p2.port.close();
		frame.remove();
		await clearAllCaches();
	}
}, 20000);

it("a late refreshedUrl from an already-tried tab whose per-port timer fired is still accepted (PR #302 low)", async () => {
	const {controller, frame} = await cachingWorker();
	const p1 = connectPort(controller);
	const p2 = connectPort(controller);
	const refreshedTarget = new URL("/emojis/refreshed-late.png", location.origin).href;
	let p1RefreshCalls = 0;
	let p2RefreshCalls = 0;
	p1.port.onmessage = (e) => {
		p1.messages.push(e.data);
		if (e.data.code === "refreshURL") {
			p1RefreshCalls++;
			// Fallback tab closes immediately after receiving the fallback refreshURL.
			p1.port.postMessage({code: "close"});
			p1.port.close();
		}
	};
	p2.port.onmessage = (e) => {
		p2.messages.push(e.data);
		if (e.data.code === "refreshURL") {
			p2RefreshCalls++;
			// Answer slightly after the 1500 ms per-port timeout, while still inside the 5 s overall budget.
			setTimeout(() => {
				p2.port.postMessage({code: "refreshedUrl", oldurl: e.data.url, url: refreshedTarget});
			}, 1750);
		}
	};
	p1.port.postMessage({code: "canRefresh", host: location.host});
	await pingPort(p1.port, p1.messages);
	p2.port.postMessage({code: "canRefresh", host: location.host});
	await pingPort(p2.port, p2.messages);

	try {
		const res = await frame.contentWindow!.fetch("/emojis/404404404404404404.png?ex=1&hm=late");
		expect(res.status).toBe(200);
		expect(p2RefreshCalls).toBe(1);
		expect(p1RefreshCalls).toBe(1);
	} finally {
		p2.port.close();
		frame.remove();
		await clearAllCaches();
	}
}, 20000);

it("Localuser.uncaptureRefreshURL notifies the SW with cantRefresh once (PR #302 low)", async () => {
	const {Localuser} = await import("./localuser");
	const postSpy = vi.spyOn(SW, "postMessage").mockResolvedValue();
	const fakeUser = Object.create(Localuser.prototype) as InstanceType<typeof Localuser>;
	(fakeUser as unknown as {refreshHost?: string}).refreshHost = "cdn.example.test";
	try {
		fakeUser.uncaptureRefreshURL();
		fakeUser.uncaptureRefreshURL();
		expect(postSpy).toHaveBeenCalledTimes(1);
		expect(postSpy).toHaveBeenCalledWith({code: "cantRefresh", host: "cdn.example.test"});
	} finally {
		postSpy.mockRestore();
	}
});

it("precached HTML fetched via a clean-URL redirect is stripped of redirected flag so navigation succeeds (TASK-42)", async () => {
	await setUpdates("redirect-precache-rev", "text/plain", 200, {
		files: JSON.stringify({"app.html": "app.html"}),
		redirectAppHtml: true,
	});
	const {controller, frame} = await cachingWorker();
	controller.postMessage({data: "enabled", code: "setMode"});
	const {port, messages} = connectPort(controller);
	await pingPort(port, messages);
	const navFrame = document.createElement("iframe");
	try {
		await seedMarker("old-redirect-rev");
		port.postMessage({code: "CheckUpdate"});
		await until(
			"redirect-precache-rev cached",
			async () => (await markerText()) === "redirect-precache-rev",
			5000,
			() => portDiagnosis(port, messages, controller),
		);
		const cached = await (await caches.open("cache")).match("/app.html");
		expect(cached).toBeTruthy();
		expect(cached!.redirected).toBe(false);

		// Real browser navigation (`mode: "navigate"`, `redirect: "manual"`) to /channels/...
		// must load cleanly from the precached /app.html without a redirected-response error.
		navFrame.src = "/channels/redirect-check";
		const loaded = new Promise<void>((res) =>
			navFrame.addEventListener("load", () => res(), {once: true}),
		);
		document.body.append(navFrame);
		await loaded;
		expect(navFrame.contentDocument?.title).toBe("clean-redirect-shell");
	} finally {
		controller.postMessage({data: "disabled", code: "setMode"});
		navFrame.remove();
		port.close();
		frame.remove();
		await clearAllCaches();
	}
}, 20000);

it("SW.setMode(Unregistered) sends close on the active port before closing it", async () => {
	const {getLocalSettings, setLocalSettings, ServiceWorkerMode} =
		await import("./utils/storage/localSettings");
	const beforeSettings = getLocalSettings();
	const beforePort = SW.port;
	const beforeWorker = SW.worker;
	const beforeRegistration = SW.registration;
	const events: string[] = [];
	const fakePort = {
		postMessage: (msg: unknown) => {
			events.push(`post:${JSON.stringify(msg)}`);
		},
		close: () => {
			events.push("close");
		},
	} as unknown as MessagePort;
	const fakeWorker = {
		postMessage: vi.fn(),
	} as unknown as ServiceWorker;
	const fakeRegistration = {
		unregister: vi.fn().mockResolvedValue(true),
	} as unknown as ServiceWorkerRegistration;
	try {
		SW.port = fakePort;
		SW.worker = fakeWorker;
		SW.registration = fakeRegistration;
		SW.setMode(ServiceWorkerMode.Unregistered);
		expect(events).toEqual(['post:{"code":"close"}', "close"]);
		expect(SW.port).toBeUndefined();
		expect(SW.worker).toBeUndefined();
	} finally {
		SW.port = beforePort;
		SW.worker = beforeWorker;
		SW.registration = beforeRegistration;
		setLocalSettings(beforeSettings);
	}
});

// --- TASK-42 remaining (Disabled-mode precache gating, offlineOnly key) + PR #310 carried lows ---

it("Disabled mode detects updates without downloading precache files, and later enabling still precaches (TASK-42)", async () => {
	await setUpdates("disabled-rev-1", "text/plain", 200, {
		files: JSON.stringify({"robots.txt": "robots.txt"}),
	});
	const {controller, frame} = await cachingWorker();
	controller.postMessage({data: "disabled", code: "setMode"});
	const {port, messages} = connectPort(controller);
	await pingPort(port, messages);
	try {
		// Same revision as first sighting: CheckUpdate reports false, no files.json fetch or marker.
		await frame.contentWindow!.fetch("/robots.txt?disabled-check=1");
		port.postMessage({code: "CheckUpdate"});
		await until(
			"Disabled CheckUpdate reply (same rev)",
			() => messages.some((m) => m.code === "updates"),
			3000,
			() => portDiagnosis(port, messages, controller),
		);
		expect(messages.find((m) => m.code === "updates")!.updates).toBe(false);
		expect((await (await fetch("/__test/sw-updates?count=1")).json()).filesHits).toBe(0);
		expect(await markerText()).toBeUndefined();

		// New revision deploys while Disabled: updates:true fires with zero precache downloads.
		const beforeCount = messages.length;
		await setUpdates("disabled-rev-2", "text/plain", 200, {
			files: JSON.stringify({"robots.txt": "robots.txt"}),
		});
		port.postMessage({code: "CheckUpdate"});
		await until(
			"Disabled CheckUpdate reply (new rev)",
			() => messages.slice(beforeCount).some((m) => m.code === "updates" && m.updates === true),
			3000,
			() => portDiagnosis(port, messages, controller),
		);
		expect((await (await fetch("/__test/sw-updates?count=1")).json()).filesHits).toBe(0);
		expect(await markerText()).toBeUndefined();

		// Switching to Enabled on disabled-rev-2 must still precache it (marker was not written)
		// and sync /disabled-rev on the precache path.
		await (await caches.open("save")).delete("/disabled-rev");
		controller.postMessage({data: "enabled", code: "setMode"});
		await waitForWorkerActivate(controller);
		await pingPort(port, messages);
		await frame.contentWindow!.fetch("/robots.txt?after-enable=1");
		await until(
			"marker written after enabling",
			async () => (await markerText()) === "disabled-rev-2",
			3000,
		);
		expect((await (await fetch("/__test/sw-updates?count=1")).json()).filesHits).toBe(1);
		const savedDisabledRev = await (await caches.open("save")).match("/disabled-rev");
		expect(await savedDisabledRev?.text()).toBe("disabled-rev-2");
	} finally {
		controller.postMessage({data: "disabled", code: "setMode"});
		port.close();
		frame.remove();
		await clearAllCaches();
	}
}, 20000);

it("Disabled mode persists its update baseline across worker restarts (TASK-42)", async () => {
	await clearAllCaches();
	await setUpdates("disabled-restart-1", "text/plain", 200, {
		files: JSON.stringify({"robots.txt": "robots.txt"}),
	});
	// Worker 1: first sighting in Disabled mode records baseline without precaching.
	const w1 = await cachingWorker();
	w1.controller.postMessage({data: "disabled", code: "setMode"});
	const p1 = connectPort(w1.controller);
	await pingPort(p1.port, p1.messages);
	p1.port.postMessage({code: "CheckUpdate"});
	await until(
		"Disabled baseline CheckUpdate reply",
		() => p1.messages.some((m) => m.code === "updates"),
		3000,
		() => portDiagnosis(p1.port, p1.messages, w1.controller),
	);
	expect(p1.messages.find((m) => m.code === "updates")!.updates).toBe(false);
	expect(await markerText()).toBeUndefined();
	p1.port.close();
	w1.frame.remove();
	for (const registration of await navigator.serviceWorker.getRegistrations()) {
		await registration.unregister();
	}

	// Worker 2: restart keeping "save", fail activate check so our CheckUpdate is the first
	// successful check after restart, and deploy disabled-restart-2.
	await setUpdates("err", "text/plain", 500);
	const reg2 = await SW.register();
	await activated(reg2);
	await waitForWorkerActivate(reg2.active!);
	const f2 = await controlledFrame();
	const c2 = f2.contentWindow!.navigator.serviceWorker.controller!;
	const p2 = connectPort(c2);
	try {
		await setUpdates("disabled-restart-2", "text/plain", 200, {
			files: JSON.stringify({"robots.txt": "robots.txt"}),
		});
		p2.port.postMessage({code: "CheckUpdate"});
		await until(
			"Disabled CheckUpdate detects deploy across restart",
			() => p2.messages.some((m) => m.code === "updates"),
			3000,
			() => portDiagnosis(p2.port, p2.messages, c2),
		);
		expect(p2.messages.find((m) => m.code === "updates")!.updates).toBe(true);
		expect((await (await fetch("/__test/sw-updates?count=1")).json()).filesHits).toBe(0);
		expect(await markerText()).toBeUndefined();
	} finally {
		p2.port.close();
		f2.remove();
	}
	for (const registration of await navigator.serviceWorker.getRegistrations()) {
		await registration.unregister();
	}

	// Worker 3: seed a stale "cache" marker (e.g. user who upgraded from HEAD or switched from
	// Enabled to Disabled); restarting on the already-reported disabled-restart-2 must NOT
	// re-fire updates:true.
	await seedMarker("stale-precache-rev");
	await setUpdates("err", "text/plain", 500);
	const reg3 = await SW.register();
	await activated(reg3);
	await waitForWorkerActivate(reg3.active!);
	const f3 = await controlledFrame();
	const c3 = f3.contentWindow!.navigator.serviceWorker.controller!;
	const p3 = connectPort(c3);
	try {
		await setUpdates("disabled-restart-2", "text/plain", 200, {
			files: JSON.stringify({"robots.txt": "robots.txt"}),
		});
		p3.port.postMessage({code: "CheckUpdate"});
		await until(
			"Disabled CheckUpdate does not repeat after restart",
			() => p3.messages.some((m) => m.code === "updates"),
			3000,
			() => portDiagnosis(p3.port, p3.messages, c3),
		);
		expect(p3.messages.find((m) => m.code === "updates")!.updates).toBe(false);
	} finally {
		p3.port.close();
		f3.remove();
		await clearAllCaches();
	}
}, 20000);

it("offlineOnly mode caches query-versioned stylesheets under cacheLookupKey and skips /getupdates write-through", async () => {
	await setUpdates("offline-css-rev", "text/plain", 200, {files: JSON.stringify({})});
	const {controller, frame} = await cachingWorker();
	await seedMarker("offline-css-rev");
	controller.postMessage({data: "offlineOnly", code: "setMode"});
	const {port, messages} = connectPort(controller);
	await pingPort(port, messages);
	try {
		const res = await frame.contentWindow!.fetch("/style.css?v=offline-pin-1");
		expect(res.ok).toBe(true);
		await until(
			"versioned style.css cached under full query key",
			async () => Boolean(await (await caches.open("cache")).match("/style.css?v=offline-pin-1")),
			2000,
		);
		// Wait briefly for the getfile-triggered checkCache (matching marker) to arm checkedrecently,
		// then delete /getupdates from cache and fetch it directly from the page: the offlineOnly
		// write-through must NOT populate the /getupdates marker key.
		await new Promise((r) => setTimeout(r, 200));
		const cache = await caches.open("cache");
		await cache.delete("/getupdates");
		const probe = await frame.contentWindow!.fetch("/getupdates");
		expect(probe.ok).toBe(true);
		await new Promise((r) => setTimeout(r, 200));
		expect(await markerText()).toBeUndefined();
	} finally {
		controller.postMessage({data: "disabled", code: "setMode"});
		port.close();
		frame.remove();
		await clearAllCaches();
	}
}, 20000);

it("getfile network fallback preserves redirected responses for non-HTML fetches (PR #310 low)", async () => {
	await setUpdates("non-html-redirect-rev", "text/plain", 200, {files: JSON.stringify({})});
	const {controller, frame} = await cachingWorker();
	await seedMarker("non-html-redirect-rev");
	controller.postMessage({data: "enabled", code: "setMode"});
	const {port, messages} = connectPort(controller);
	await pingPort(port, messages);
	try {
		const res = await frame.contentWindow!.fetch("/__test/sw-redirect");
		expect(res.status).toBe(200);
		expect(await res.text()).toBe("redirect-target-body");
		expect(res.redirected).toBe(true);
		expect(new URL(res.url).searchParams.get("target")).toBe("1");
	} finally {
		controller.postMessage({data: "disabled", code: "setMode"});
		port.close();
		frame.remove();
		await clearAllCaches();
	}
}, 20000);

it("SW.checkUpdates returns a distinct timedOut result when the worker does not answer in time (PR #310 low)", async () => {
	const beforePort = SW.port;
	const beforeNeedsUpdate = SW.needsUpdate;
	const listenersBefore = SW.eventListeners.get("updates")?.size ?? 0;
	vi.useFakeTimers();
	try {
		SW.needsUpdate = false;
		// Silent port: never sends an `updates` reply so the safety timeout fires.
		SW.port = {postMessage: vi.fn()} as unknown as MessagePort;
		const pending = SW.checkUpdates();
		await vi.advanceTimersByTimeAsync(60_000);
		expect(await pending).toBe("timedOut");
		expect(SW.eventListeners.get("updates")?.size ?? 0).toBe(listenersBefore);
	} finally {
		vi.useRealTimers();
		SW.port = beforePort;
		SW.needsUpdate = beforeNeedsUpdate;
	}
});

it("SW.setMode(non-Unregistered) triggers SW.start once and skips re-entry while starting (PR #310 low)", async () => {
	const {getLocalSettings, setLocalSettings, ServiceWorkerMode} =
		await import("./utils/storage/localSettings");
	const beforeSettings = getLocalSettings();
	const beforePort = SW.port;
	const beforeWorker = SW.worker;
	const beforeRegistration = SW.registration;
	let resolveRegister!: (reg: ServiceWorkerRegistration) => void;
	const registerSpy = vi.spyOn(SW, "register").mockImplementation(
		() =>
			new Promise<ServiceWorkerRegistration>((res) => {
				resolveRegister = res;
			}),
	);
	try {
		SW.port = undefined;
		SW.worker = undefined;
		SW.setMode(ServiceWorkerMode.Enabled);
		SW.setMode(ServiceWorkerMode.OfflineOnly);
		expect(registerSpy).toHaveBeenCalledTimes(1);
		resolveRegister({
			installing: null,
			waiting: null,
			active: null,
		} as ServiceWorkerRegistration);
		await Promise.resolve();
		await Promise.resolve();
	} finally {
		registerSpy.mockRestore();
		SW.port = beforePort;
		SW.worker = beforeWorker;
		SW.registration = beforeRegistration;
		setLocalSettings(beforeSettings);
	}
});

it("SW.start aborts and unregisters when mode flips to Unregistered mid-register (PR #310 low)", async () => {
	const {getLocalSettings, setLocalSettings, ServiceWorkerMode} =
		await import("./utils/storage/localSettings");
	const beforeSettings = getLocalSettings();
	const beforePort = SW.port;
	const beforeWorker = SW.worker;
	let resolveRegister!: (reg: ServiceWorkerRegistration) => void;
	const unregister = vi.fn().mockResolvedValue(true);
	const registerSpy = vi.spyOn(SW, "register").mockImplementation(
		() =>
			new Promise<ServiceWorkerRegistration>((res) => {
				resolveRegister = res;
			}),
	);
	try {
		setLocalSettings({...beforeSettings, serviceWorkerMode: ServiceWorkerMode.Enabled});
		SW.port = undefined;
		SW.worker = undefined;
		const startPromise = SW.start();
		// Flip back to Unregistered while register() is still pending.
		setLocalSettings({...beforeSettings, serviceWorkerMode: ServiceWorkerMode.Unregistered});
		resolveRegister({
			installing: null,
			waiting: null,
			active: {postMessage: vi.fn(), state: "activated", addEventListener: vi.fn()},
			unregister,
		} as unknown as ServiceWorkerRegistration);
		await startPromise;
		expect(unregister).toHaveBeenCalledTimes(1);
		expect(SW.worker).toBeUndefined();
		expect(SW.port).toBeUndefined();
	} finally {
		registerSpy.mockRestore();
		SW.port = beforePort;
		SW.worker = beforeWorker;
		setLocalSettings(beforeSettings);
	}
});

it("API-trace fetch rejection settles cleanly without wedging the worker (PR #310 low)", async () => {
	await setUpdates("trace-reject-rev", "text/plain", 200, {files: JSON.stringify({})});
	const {controller, frame} = await cachingWorker();
	await seedMarker("trace-reject-rev");
	// Control: in enabled mode without apiUrls, a GET to a failing same-origin URL enters
	// getfile() and returns a 503 fallback response rather than rejecting.
	controller.postMessage({data: "enabled", code: "setMode"});
	const {port, messages} = connectPort(controller);
	await pingPort(port, messages);
	try {
		const control = await frame.contentWindow!.fetch("/__test/sw-trace-fail").then(
			(res) => `status:${res.status}`,
			() => "rejected" as const,
		);
		expect(control).toBe("status:503");

		// With apiUrls set, the same GET enters the apiHosts trace branch and rejects cleanly.
		port.postMessage({code: "apiUrls", hosts: [location.host]});
		await pingPort(port, messages);
		const outcome = await Promise.race([
			frame.contentWindow!.fetch("/__test/sw-trace-fail").then(
				(res) => `status:${res.status}`,
				() => "rejected" as const,
			),
			new Promise((res) => setTimeout(() => res("timeout"), 5000)),
		]);
		expect(outcome).toBe("rejected");
		const traceStats = await (await fetch("/__test/sw-trace")).json();
		expect(traceStats.failHits).toBeGreaterThanOrEqual(2);
		// Worker must still be alive and responsive after the rejected trace fetch.
		expect(await pingPort(port, messages)).toBeGreaterThanOrEqual(1);
	} finally {
		port.postMessage({code: "apiUrls"});
		controller.postMessage({data: "disabled", code: "setMode"});
		port.close();
		frame.remove();
		await clearAllCaches();
	}
}, 20000);

it("downloadAllFiles bounds concurrent precache fetches below the HTTP/1.1 connection cap (PR #310 low)", async () => {
	const probes: Record<string, string> = {};
	for (let i = 0; i < 10; i++) {
		probes[`ok-${i}`] = `ok-${i}`;
	}
	const manifest = {__test: {"sw-precache-probe": probes}};
	await setUpdates("bounded-batch-rev", "text/plain", 200, {files: JSON.stringify(manifest)});
	const {controller, frame} = await cachingWorker();
	controller.postMessage({data: "enabled", code: "setMode"});
	const {port, messages} = connectPort(controller);
	await pingPort(port, messages);
	await seedMarker("old-batch-rev");
	try {
		port.postMessage({code: "CheckUpdate"});
		await until(
			"bounded-batch-rev broadcast",
			() => messages.some((m) => m.code === "updates" && m.updates === true),
			5000,
			() => portDiagnosis(port, messages, controller),
		);
		const probeStats = await (await fetch("/__test/sw-precache-probe")).json();
		expect(probeStats.started).toBe(10);
		expect(probeStats.maxConcurrent).toBeGreaterThanOrEqual(2);
		// Strictly below Chromium's 6-connection HTTP/1.1 per-host cap so unbounded fetches fail.
		expect(probeStats.maxConcurrent).toBeLessThanOrEqual(4);
		const cache = await caches.open("cache");
		for (let i = 0; i < 10; i++) {
			expect(await cache.match(`/__test/sw-precache-probe/ok-${i}`)).not.toBeNull();
		}
		expect(await markerText()).toBe("bounded-batch-rev");
	} finally {
		controller.postMessage({data: "disabled", code: "setMode"});
		port.close();
		frame.remove();
		await clearAllCaches();
	}
}, 20000);

it("downloadAllFiles aborts and writes no marker when a precache response fails mid-body", async () => {
	const manifest = {
		__test: {
			"sw-precache-probe": {
				"trunc-1": "trunc-1",
				"ok-after": "ok-after",
			},
		},
	};
	await setUpdates("trunc-precache-rev", "text/plain", 200, {files: JSON.stringify(manifest)});
	const {controller, frame} = await cachingWorker();
	controller.postMessage({data: "enabled", code: "setMode"});
	const {port, messages} = connectPort(controller);
	await pingPort(port, messages);
	await seedMarker("old-trunc-rev");
	try {
		port.postMessage({code: "CheckUpdate"});
		await until(
			"CheckUpdate settles false after mid-body failure",
			() => messages.some((m) => m.code === "updates"),
			5000,
			() => portDiagnosis(port, messages, controller),
		);
		expect(messages.some((m) => m.code === "updates" && m.updates === true)).toBe(false);
		expect(await markerText()).not.toBe("trunc-precache-rev");
	} finally {
		controller.postMessage({data: "disabled", code: "setMode"});
		port.close();
		frame.remove();
		await clearAllCaches();
	}
}, 20000);

it("Disabled mode ignores a pre-existing stale cache marker when no disabled-rev baseline exists (PR #311 low)", async () => {
	await clearAllCaches();
	// Simulate a user already in Disabled mode who still has an old precache marker in "cache"
	// from earlier Enabled usage, but no persisted /disabled-rev baseline in "save".
	await (await caches.open("save")).put("/mode", new Response("disabled"));
	await seedMarker("stale-precache-rev");
	await setUpdates("err", "text/plain", 500);
	const reg = await SW.register();
	await activated(reg);
	await waitForWorkerActivate(reg.active!);
	const frame = await controlledFrame();
	const controller = frame.contentWindow!.navigator.serviceWorker.controller!;
	const {port, messages} = connectPort(controller);
	try {
		await setUpdates("current-disabled-rev", "text/plain", 200, {
			files: JSON.stringify({"robots.txt": "robots.txt"}),
		});
		port.postMessage({code: "CheckUpdate"});
		await until(
			"Disabled CheckUpdate establishes baseline without spurious updates:true",
			() => messages.some((m) => m.code === "updates"),
			3000,
			() => portDiagnosis(port, messages, controller),
		);
		expect(messages.find((m) => m.code === "updates")!.updates).toBe(false);
		expect((await (await fetch("/__test/sw-updates?count=1")).json()).filesHits).toBe(0);
		const savedDisabledRev = await (await caches.open("save")).match("/disabled-rev");
		expect(await savedDisabledRev?.text()).toBe("current-disabled-rev");

		// A subsequent real deploy must still fire updates:true against the new baseline.
		const beforeCount = messages.length;
		await setUpdates("next-disabled-rev", "text/plain", 200, {
			files: JSON.stringify({"robots.txt": "robots.txt"}),
		});
		port.postMessage({code: "CheckUpdate"});
		await until(
			"Disabled CheckUpdate detects real deploy after establishing baseline",
			() => messages.slice(beforeCount).some((m) => m.code === "updates"),
			3000,
			() => portDiagnosis(port, messages, controller),
		);
		expect(messages.slice(beforeCount).find((m) => m.code === "updates")!.updates).toBe(true);
	} finally {
		port.close();
		frame.remove();
		await clearAllCaches();
	}
}, 20000);

it("awaitActivate waits for already-queued in-flight update work before replying done (PR #332 low)", async () => {
	const {controller, frame} = await cachingWorker({failingUpdates: true});
	controller.postMessage({data: "enabled", code: "setMode"});
	const {port, messages} = connectPort(controller);
	await pingPort(port, messages);
	await setUpdates("await-activate-rev", "text/plain", 200, {
		files: JSON.stringify({"robots.txt": "robots.txt"}),
		filesDelayMs: 800,
	});
	await seedMarker("old-await-rev");
	try {
		port.postMessage({code: "CheckUpdate"});
		// Wait until CheckUpdate has started and cleared the old cache before snapshotting
		// inFlightCheck while it is still suspended on the delayed /files.json fetch.
		await until(
			"in-flight check clears old marker",
			async () => (await markerText()) === undefined,
		);

		const mc = new MessageChannel();
		let reply: unknown;
		try {
			reply = await new Promise((res, rej) => {
				const timer = setTimeout(() => rej(new Error("awaitActivate timed out")), 5000);
				mc.port1.onmessage = (e) => {
					clearTimeout(timer);
					res(e.data);
				};
				controller.postMessage({code: "awaitActivate"}, [mc.port2]);
			});
		} finally {
			mc.port1.close();
		}
		expect(reply).toBe("done");
		// By the time awaitActivate replies, the delayed in-flight update must have completed.
		expect(await markerText()).toBe("await-activate-rev");
	} finally {
		controller.postMessage({data: "disabled", code: "setMode"});
		port.close();
		frame.remove();
		await clearAllCaches();
	}
}, 20000);

it("up-to-date Enabled check syncs /disabled-rev so switching to Disabled still detects the next deploy", async () => {
	await clearAllCaches();
	// Seed a worker starting in Enabled mode with a matching precache marker and no /disabled-rev
	// (e.g. upgraded from an older build before /disabled-rev existed).
	await (await caches.open("save")).put("/mode", new Response("enabled"));
	await seedMarker("enabled-sync-rev-1");
	await setUpdates("err", "text/plain", 500);
	const reg = await SW.register();
	await activated(reg);
	await waitForWorkerActivate(reg.active!);
	const frame = await controlledFrame();
	const controller = frame.contentWindow!.navigator.serviceWorker.controller!;
	const {port, messages} = connectPort(controller);
	try {
		await setUpdates("enabled-sync-rev-1", "text/plain", 200, {
			files: JSON.stringify({"robots.txt": "robots.txt"}),
		});
		port.postMessage({code: "CheckUpdate"});
		await until(
			"up-to-date Enabled CheckUpdate reply",
			() => messages.some((m) => m.code === "updates"),
			3000,
			() => portDiagnosis(port, messages, controller),
		);
		expect(messages.find((m) => m.code === "updates")!.updates).toBe(false);
		const synced = await (await caches.open("save")).match("/disabled-rev");
		expect(await synced?.text()).toBe("enabled-sync-rev-1");

		// Switching to Disabled mode must retain that baseline and detect a deploy.
		const beforeCount = messages.length;
		controller.postMessage({data: "disabled", code: "setMode"});
		await waitForWorkerActivate(controller);
		await pingPort(port, messages);
		await setUpdates("enabled-sync-rev-2", "text/plain", 200, {
			files: JSON.stringify({"robots.txt": "robots.txt"}),
		});
		port.postMessage({code: "CheckUpdate"});
		await until(
			"Disabled CheckUpdate detects deploy after Enabled sync",
			() => messages.slice(beforeCount).some((m) => m.code === "updates"),
			3000,
			() => portDiagnosis(port, messages, controller),
		);
		expect(messages.slice(beforeCount).find((m) => m.code === "updates")!.updates).toBe(true);
	} finally {
		controller.postMessage({data: "disabled", code: "setMode"});
		port.close();
		frame.remove();
		await clearAllCaches();
	}
}, 20000);

// The page sends it on its port (SW.postMessage), not as a message to the worker itself.
it("told on the page's port, the worker drops the cached attachments and its list of them", async () => {
	for (const name of await caches.keys()) await caches.delete(name);
	const file = location.origin + "/attachments/1/2/a.png";
	await (await caches.open("cdn")).put(file, new Response("picture"));
	await (await caches.open("save")).put("/save", new Response(JSON.stringify({[file]: 1})));
	const registration = await SW.register();
	await activated(registration);
	const channel = new MessageChannel();
	registration.active!.postMessage({code: "port", port: channel.port2}, [channel.port2]);

	channel.port1.postMessage({code: "clearCdnCache"});

	await expect.poll(() => caches.has("cdn"), {timeout: 3000}).toBe(false);
	await expect
		.poll(async () => (await (await caches.open("save")).match("/save"))?.text(), {timeout: 3000})
		.toBeUndefined();
});

// --- TASK-40(b): offline fallback, registerFailure/registerSuccess, TASK-40(c): ordering & no-ports ---

async function setSwFail(path?: string, mode?: string, body?: string) {
	if (!path) {
		const res = await fetch("/__test/sw-fail");
		expect(res.ok).toBe(true);
		return;
	}
	const params = new URLSearchParams({path});
	if (mode) params.set("mode", mode);
	if (body !== undefined) params.set("body", body);
	const res = await fetch(`/__test/sw-fail?${params}`);
	expect(res.ok).toBe(true);
}

it("offlineOnly serves the cached copy when a same-origin fetch fails on the network (TASK-40b)", async () => {
	const {controller, frame} = await cachingWorker();
	controller.postMessage({data: "offlineOnly", code: "setMode"});
	const {port, messages} = connectPort(controller);
	await pingPort(port, messages);
	try {
		await (await caches.open("cache")).put("/robots.txt", new Response("cached-offline-robots"));
		await setSwFail("/robots.txt", "destroy");
		const res = await frame.contentWindow!.fetch("/robots.txt");
		expect(res.ok).toBe(true);
		expect(await res.text()).toBe("cached-offline-robots");
	} finally {
		await setSwFail();
		controller.postMessage({data: "disabled", code: "setMode"});
		port.close();
		frame.remove();
		await clearAllCaches();
	}
}, 20000);

it("offlineOnly resets failure count on success and flips offline after >5 consecutive failures (TASK-40b)", async () => {
	await setUpdates("threshold-rev");
	const {controller, frame} = await cachingWorker();
	controller.postMessage({data: "offlineOnly", code: "setMode"});
	const {port, messages} = connectPort(controller);
	await pingPort(port, messages);
	try {
		await (await caches.open("cache")).put("/robots.txt", new Response("cached-threshold-robots"));
		// 4 failures (< threshold)
		await setSwFail("/__test/sw-fail-probe", "500", "server-err");
		for (let i = 0; i < 4; i++) {
			expect((await frame.contentWindow!.fetch("/__test/sw-fail-probe")).status).toBe(500);
		}
		// 1 success resets fails counter via registerSuccess()
		await setSwFail("/__test/sw-ok-probe", "200", "network-fresh");
		const fresh = await frame.contentWindow!.fetch("/__test/sw-ok-probe");
		expect(fresh.status).toBe(200);
		expect(await fresh.text()).toBe("network-fresh");

		// 4 more failures still below >5 because success reset the counter (4+4 would be 8 > 5)
		for (let i = 0; i < 4; i++) {
			expect((await frame.contentWindow!.fetch("/__test/sw-fail-probe")).status).toBe(500);
		}
		// Seed a cached copy on a dedicated probe path so this assertion fails if the
		// reset did not happen (an offline worker would serve the cached copy instead).
		await (
			await caches.open("cache")
		).put("/__test/sw-online-probe", new Response("cached-still-online"));
		await setSwFail("/__test/sw-online-probe", "200", "network-still-online");
		const stillOnline = await frame.contentWindow!.fetch("/__test/sw-online-probe");
		expect(stillOnline.status).toBe(200);
		expect(await stillOnline.text()).toBe("network-still-online");

		// Seed a separate cached probe path so putInCache from the online check cannot race it,
		// then trigger 6 consecutive failures (>5) -> markOffline().
		await (
			await caches.open("cache")
		).put("/__test/sw-offline-probe", new Response("cached-threshold-offline"));
		for (let i = 0; i < 6; i++) {
			expect((await frame.contentWindow!.fetch("/__test/sw-fail-probe")).status).toBe(500);
		}

		// Even though the server now answers 200, isOffline() serves the cached copy
		await setSwFail("/__test/sw-offline-probe", "200", "network-recovered");
		const offlineHit = await frame.contentWindow!.fetch("/__test/sw-offline-probe");
		expect(offlineHit.ok).toBe(true);
		expect(await offlineHit.text()).toBe("cached-threshold-offline");
	} finally {
		await setSwFail();
		controller.postMessage({data: "disabled", code: "setMode"});
		port.close();
		frame.remove();
		await clearAllCaches();
	}
}, 20000);

it("enabled mode falls back to cache or returns 503 when an origin fetch fails (TASK-40b)", async () => {
	const {controller, frame} = await cachingWorker();
	controller.postMessage({data: "enabled", code: "setMode"});
	const {port, messages} = connectPort(controller);
	await pingPort(port, messages);
	try {
		await setUpdates("<html>fallback</html>", "text/html");
		port.postMessage({code: "CheckUpdate"});
		await until(
			"updatesUnavailable check",
			() => messages.some((m) => m.code === "updates"),
			5000,
			() => portDiagnosis(port, messages, controller),
		);
		await (await caches.open("cache")).put("/robots.txt", new Response("cached-enabled-robots"));
		await setSwFail("/robots.txt", "destroy");
		const cachedRes = await frame.contentWindow!.fetch("/robots.txt");
		expect(cachedRes.ok).toBe(true);
		expect(await cachedRes.text()).toBe("cached-enabled-robots");

		await setSwFail("/uncached-task40.txt", "destroy");
		const missRes = await frame.contentWindow!.fetch("/uncached-task40.txt");
		expect(missRes.status).toBe(503);
		expect(await missRes.text()).toBe("service worker: origin fetch failed");
	} finally {
		await setSwFail();
		controller.postMessage({data: "disabled", code: "setMode"});
		port.close();
		frame.remove();
		await clearAllCaches();
	}
}, 20000);

it("writes the /getupdates marker only after downloadAllFiles finishes (TASK-40c)", async () => {
	const {controller, frame} = await cachingWorker({failingUpdates: true});
	controller.postMessage({data: "enabled", code: "setMode"});
	const {port, messages} = connectPort(controller);
	await pingPort(port, messages);
	await setUpdates("order-rev", "text/plain", 200, {
		files: JSON.stringify({"robots.txt": "x"}),
		filesDelayMs: 1200,
	});
	await seedMarker("old-order-rev");
	try {
		port.postMessage({code: "CheckUpdate"});
		await until(
			"old marker deleted before download",
			async () => (await markerText()) === undefined,
		);
		// Wait partway through the 1200 ms /files.json delay and confirm the new marker
		// has not been written yet while the download is still in flight.
		await new Promise((r) => setTimeout(r, 400));
		expect(await markerText()).toBeUndefined();
		await until(
			"updates:true broadcast after download",
			() => messages.some((m) => m.code === "updates" && m.updates === true),
			5000,
			() => portDiagnosis(port, messages, controller),
		);
		expect(await (await caches.open("cache")).match("/robots.txt")).not.toBeNull();
		expect(await markerText()).toBe("order-rev");
	} finally {
		controller.postMessage({data: "disabled", code: "setMode"});
		port.close();
		frame.remove();
		await clearAllCaches();
	}
}, 20000);

it("tryToClose completes cleanly when an update finishes with no ports connected (TASK-40c)", async () => {
	await clearAllCaches();
	await (await caches.open("save")).put("/mode", new Response("enabled"));
	await setUpdates("noports-rev", "text/plain", 200, {
		files: JSON.stringify({"robots.txt": "x"}),
	});
	const reg = await SW.register();
	await activated(reg);
	await waitForWorkerActivate(reg.active!);
	await until("marker written with zero ports", async () => (await markerText()) === "noports-rev");
	const {port, messages} = connectPort(reg.active!);
	try {
		const count = await pingPort(port, messages);
		expect(count).toBeGreaterThanOrEqual(1);
	} finally {
		port.close();
		await clearAllCaches();
	}
}, 20000);
