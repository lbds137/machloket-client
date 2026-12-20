import {afterEach, beforeEach, expect, it, vi} from "vitest";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first) — same bootstrap as the other suites.
await import("./localuser");
const {I18n} = await import("./i18n");
const {FakeWebSocket, gatewayUser} = await import("./test/gateway");

beforeEach(() => {
	FakeWebSocket.sockets = [];
	vi.stubGlobal("WebSocket", FakeWebSocket);
	vi.useFakeTimers();
});
afterEach(() => {
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

it("a first socket that drops before READY still builds the app once the retry is READY", async () => {
	// No session yet: this is the app's very first connect.
	const user = gatewayUser();
	const loaduser = vi.fn();
	const init = vi.fn(async () => {});
	Object.assign(user, {
		loaduser,
		init,
		handleEvent: async () => {},
		abandonMemberRequests: () => {},
	});
	// The startup chain waits on this promise (index.ts), which only READY settles.
	user.initwebsocket();
	FakeWebSocket.sockets[0].emit("close", {code: 1006});
	await vi.advanceTimersByTimeAsync(0);

	const retry = FakeWebSocket.sockets[1];
	expect(retry).toBeDefined();
	retry.emit("open", {});
	retry.emit("message", {data: JSON.stringify({op: 0, t: "READY", s: 1, d: {}})});
	await vi.advanceTimersByTimeAsync(0);

	expect(loaduser).toHaveBeenCalledTimes(1);
	expect(init).toHaveBeenCalledTimes(1);
});

it("onFirstReady runs once after a first-socket pre-READY drop and not again on later reconnects (TASK-67 G11a)", async () => {
	const user = gatewayUser();
	const loaduser = vi.fn();
	const resolveUrl = vi.fn(async () => {});
	const onFirstReady = vi.fn();
	Object.assign(user, {
		firstUrlResolve: true,
		onFirstReady,
		loaduser,
		resolveUrl,
		unload: vi.fn(),
		handleEvent: async () => {},
		abandonMemberRequests: () => {},
	});

	void user.initwebsocket();
	FakeWebSocket.sockets[0].emit("close", {code: 1006});
	await vi.advanceTimersByTimeAsync(0);

	const retry = FakeWebSocket.sockets[1];
	retry.emit("open", {});
	retry.emit("message", {data: JSON.stringify({op: 0, t: "READY", s: 1, d: {}})});
	await vi.advanceTimersByTimeAsync(0);

	expect(loaduser).toHaveBeenCalledTimes(1);
	expect(resolveUrl).toHaveBeenCalledWith(true);
	expect(onFirstReady).toHaveBeenCalledTimes(1);

	// A later reconnect re-runs init() but must not fire onFirstReady a second time.
	await user.init();
	expect(resolveUrl).toHaveBeenCalledWith(false);
	expect(onFirstReady).toHaveBeenCalledTimes(1);
});

it("a first socket that drops mid-gottenReady still runs init and onFirstReady when the retry resumes (TASK-67 G11a)", async () => {
	const user = gatewayUser();
	const loaduser = vi.fn();
	const resolveUrl = vi.fn(async () => {});
	const onFirstReady = vi.fn();
	let releaseReady!: () => void;
	const readyGate = new Promise<void>((res) => (releaseReady = res));
	Object.assign(user, {
		firstUrlResolve: true,
		onFirstReady,
		loaduser,
		resolveUrl,
		abandonMemberRequests: () => {},
		gottenReady: vi.fn(async () => {
			user.session_id = "sess-mid";
			user.resume_gateway_url = "wss://resume.test";
			await readyGate;
		}),
	});

	void user.initwebsocket();
	const ws0 = FakeWebSocket.sockets[0];
	ws0.emit("open", {});
	ws0.emit("message", {data: JSON.stringify({op: 0, t: "READY", s: 1, d: {}})});
	await vi.advanceTimersByTimeAsync(0);

	// Socket 0 drops while gottenReady is still suspended (after session_id was recorded).
	ws0.emit("close", {code: 1006});
	await vi.advanceTimersByTimeAsync(0);
	// Now socket 0's gottenReady finishes, but its returny() is guarded by ws === this.ws.
	releaseReady();
	await vi.advanceTimersByTimeAsync(0);

	const ws1 = FakeWebSocket.sockets[1];
	expect(ws1).toBeDefined();
	ws1.emit("open", {});
	expect(ws1.sent.find((m) => m.op === 6)).toBeDefined();
	ws1.emit("message", {data: JSON.stringify({op: 0, t: "RESUMED", s: 2, d: {}})});
	await vi.advanceTimersByTimeAsync(0);

	expect(loaduser).toHaveBeenCalledTimes(1);
	expect(resolveUrl).toHaveBeenCalledTimes(1);
	expect(resolveUrl).toHaveBeenCalledWith(true);
	expect(onFirstReady).toHaveBeenCalledTimes(1);
});

it("a fast-retry RESUMED waits for an interrupted gottenReady to finish before running init (TASK-246)", async () => {
	const user = gatewayUser();
	const loaduser = vi.fn();
	const onFirstReady = vi.fn();
	let guildsReady = false;
	let sawGuildsReady = false;
	const resolveUrl = vi.fn(async () => {
		sawGuildsReady = guildsReady;
	});
	let releaseReady!: () => void;
	const readyGate = new Promise<void>((res) => (releaseReady = res));
	Object.assign(user, {
		firstUrlResolve: true,
		onFirstReady,
		loaduser,
		resolveUrl,
		abandonMemberRequests: () => {},
		gottenReady: vi.fn(async () => {
			user.session_id = "sess-mid";
			user.resume_gateway_url = "wss://resume.test";
			await readyGate;
			guildsReady = true;
		}),
	});

	void user.initwebsocket();
	const ws0 = FakeWebSocket.sockets[0];
	ws0.emit("open", {});
	ws0.emit("message", {data: JSON.stringify({op: 0, t: "READY", s: 1, d: {}})});
	await vi.advanceTimersByTimeAsync(0);

	// Socket 0 drops while gottenReady is still building guildids, and socket 1 resumes first.
	ws0.emit("close", {code: 1006});
	await vi.advanceTimersByTimeAsync(0);
	const ws1 = FakeWebSocket.sockets[1];
	expect(ws1).toBeDefined();
	ws1.emit("open", {});
	ws1.emit("message", {data: JSON.stringify({op: 0, t: "RESUMED", s: 2, d: {}})});
	await vi.advanceTimersByTimeAsync(0);

	expect(loaduser).not.toHaveBeenCalled();
	expect(resolveUrl).not.toHaveBeenCalled();

	// Once the interrupted gottenReady finishes populating guildids, init() runs cleanly.
	releaseReady();
	await vi.advanceTimersByTimeAsync(0);

	expect(loaduser).toHaveBeenCalledTimes(1);
	expect(resolveUrl).toHaveBeenCalledTimes(1);
	expect(resolveUrl).toHaveBeenCalledWith(true);
	expect(sawGuildsReady).toBe(true);
	expect(onFirstReady).toHaveBeenCalledTimes(1);
});

it("a fast-retry socket that closes while awaiting readyInFlight does not run loaduser or init (TASK-246)", async () => {
	await I18n.done;
	const loading = document.createElement("div");
	loading.id = "loading";
	const loadDesc = document.createElement("div");
	loadDesc.id = "load-desc";
	document.body.append(loading, loadDesc);
	try {
		const user = gatewayUser();
		const loaduser = vi.fn();
		const resolveUrl = vi.fn(async () => {});
		const onFirstReady = vi.fn();
		let releaseReady!: () => void;
		const readyGate = new Promise<void>((res) => (releaseReady = res));
		Object.assign(user, {
			firstUrlResolve: true,
			onFirstReady,
			loaduser,
			resolveUrl,
			unload: vi.fn(),
			abandonMemberRequests: () => {},
			gottenReady: vi.fn(async () => {
				user.session_id = "sess-mid";
				user.resume_gateway_url = "wss://resume.test";
				await readyGate;
			}),
		});

		void user.initwebsocket();
		const ws0 = FakeWebSocket.sockets[0];
		ws0.emit("open", {});
		ws0.emit("message", {data: JSON.stringify({op: 0, t: "READY", s: 1, d: {}})});
		await vi.advanceTimersByTimeAsync(0);

		// Socket 0 drops -> fast-retry socket 1 resumes while gottenReady is still pending.
		ws0.emit("close", {code: 1006});
		await vi.advanceTimersByTimeAsync(0);
		const ws1 = FakeWebSocket.sockets[1];
		ws1.emit("open", {});
		ws1.emit("message", {data: JSON.stringify({op: 0, t: "RESUMED", s: 2, d: {}})});
		await vi.advanceTimersByTimeAsync(0);

		// Socket 1 closes terminally before readyInFlight finishes (this.ws becomes undefined).
		ws1.emit("close", {code: 4040});
		await vi.advanceTimersByTimeAsync(0);

		releaseReady();
		await vi.advanceTimersByTimeAsync(0);

		expect(loaduser).not.toHaveBeenCalled();
		expect(resolveUrl).not.toHaveBeenCalled();
		expect(onFirstReady).not.toHaveBeenCalled();
	} finally {
		loading.remove();
		loadDesc.remove();
	}
});

it("a fast-retry RESUMED while initial init() is still awaiting resolveUrl does not run init() concurrently", async () => {
	const user = gatewayUser();
	const loaduser = vi.fn();
	let releaseResolve!: () => void;
	const resolveGate = new Promise<void>((res) => (releaseResolve = res));
	const resolveUrl = vi.fn(() => resolveGate);
	const onFirstReady = vi.fn();
	Object.assign(user, {
		firstUrlResolve: true,
		onFirstReady,
		loaduser,
		resolveUrl,
		session_id: "sess-live",
		resume_gateway_url: "wss://resume.test",
		abandonMemberRequests: () => {},
	});

	void user.initwebsocket(true);
	const ws0 = FakeWebSocket.sockets[0];
	ws0.emit("open", {});
	ws0.emit("message", {data: JSON.stringify({op: 0, t: "RESUMED", s: 1, d: {}})});
	await vi.advanceTimersByTimeAsync(0);

	// Initial boot has entered init() and is still awaiting resolveUrl().
	const initialInit = user.init();
	expect(resolveUrl).toHaveBeenCalledTimes(1);

	// Socket 0 drops and fast-retry socket 1 resumes before resolveUrl() finishes.
	ws0.emit("close", {code: 1006});
	await vi.advanceTimersByTimeAsync(0);
	const ws1 = FakeWebSocket.sockets[1];
	ws1.emit("open", {});
	ws1.emit("message", {data: JSON.stringify({op: 0, t: "RESUMED", s: 2, d: {}})});
	await vi.advanceTimersByTimeAsync(0);

	expect(resolveUrl).toHaveBeenCalledTimes(1);
	releaseResolve();
	await initialInit;
	expect(onFirstReady).toHaveBeenCalledTimes(1);
});

it("a swapped-out account skips loaduser and resolveUrl when a fast-retry settles or init() is entered", async () => {
	const user = gatewayUser();
	const loaduser = vi.fn();
	const resolveUrl = vi.fn(async () => {});
	const onFirstReady = vi.fn();
	Object.assign(user, {
		firstUrlResolve: true,
		onFirstReady,
		loaduser,
		resolveUrl,
		handleEvent: async () => {},
		abandonMemberRequests: () => {},
	});

	void user.initwebsocket();
	FakeWebSocket.sockets[0].emit("close", {code: 1006});
	await vi.advanceTimersByTimeAsync(0);

	const retry = FakeWebSocket.sockets[1];
	retry.emit("open", {});
	// Account swaps out before the retry's READY settles its .then() callback.
	user.swapped = true;
	retry.emit("message", {data: JSON.stringify({op: 0, t: "READY", s: 1, d: {}})});
	await vi.advanceTimersByTimeAsync(0);

	expect(loaduser).not.toHaveBeenCalled();
	expect(resolveUrl).not.toHaveBeenCalled();
	expect(onFirstReady).not.toHaveBeenCalled();

	// Direct init() on a swapped account also bails before touching the DOM.
	await user.init();
	expect(resolveUrl).not.toHaveBeenCalled();
});
