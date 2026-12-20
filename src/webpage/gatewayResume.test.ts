import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first) — same bootstrap as the other suites.
await import("./localuser");
const {GOOD_CONNECTION_MS} = await import("./localuser");
const {I18n} = await import("./i18n");
const {FakeWebSocket, gatewayUser} = await import("./test/gateway");

/** A user mid-session: READY gave it a session to resume. */
function sessionUser() {
	const user = gatewayUser();
	user.session_id = "sess-1";
	user.resume_gateway_url = "wss://resume.test";
	user.lastSequence = 41;
	return user;
}

/** Answers the socket's RESUME the way Spacebar does once it has replayed what was missed. */
async function resumeOn(ws: InstanceType<typeof FakeWebSocket>) {
	ws.emit("open", {});
	ws.emit("message", {data: JSON.stringify({op: 0, t: "RESUMED", s: 42, d: {}})});
	await vi.advanceTimersByTimeAsync(0);
}

describe("gateway resume", () => {
	beforeEach(() => {
		FakeWebSocket.sockets = [];
		vi.stubGlobal("WebSocket", FakeWebSocket);
		vi.useFakeTimers();
	});
	afterEach(() => {
		vi.unstubAllGlobals();
		vi.useRealTimers();
	});

	it("a resumed session can resume again on the next drop", async () => {
		const user = sessionUser();
		user.initwebsocket(true);
		const ws = FakeWebSocket.sockets[0];
		await resumeOn(ws);

		expect(ws.sent.find((m) => m.op === 6)).toMatchObject({d: {session_id: "sess-1", seq: 41}});
		expect(user.session_id).toBe("sess-1");
		expect(user.resume_gateway_url).toBe("wss://resume.test");
	});

	it("a resume counts as a good connection, so the next drop resumes instead of reloading", async () => {
		const user = sessionUser();
		user.errorBackoff = 1;
		const done = user.initwebsocket(true);
		let settled = false;
		done.then(() => (settled = true));

		await resumeOn(FakeWebSocket.sockets[0]);

		expect(settled).toBe(true);
		expect(user.errorBackoff).toBe(0);
	});

	// A pin, not red-first: the old code forgot the session earlier (on sending RESUME).
	it("a refused resume (INVALID_SESSION) forgets the session", async () => {
		const user = sessionUser();
		user.initwebsocket(true);
		const ws = FakeWebSocket.sockets[0];
		ws.emit("open", {});

		ws.emit("message", {data: JSON.stringify({op: 9, d: false})});
		await vi.advanceTimersByTimeAsync(0);

		expect(ws.closed).toBe(4041);
		expect(user.session_id).toBeUndefined();
		expect(user.resume_gateway_url).toBeUndefined();
	});

	it("a member lookup in flight when the socket drops is asked again after the resume", async () => {
		const user = sessionUser();
		Object.assign(user, {
			fetchingmembers: new Map(),
			memberLookupDrops: new Map(),
			noncemap: new Map(),
			noncebuild: new Map(),
			waitingmembers: new Map([["g1", new Map([["u1", () => {}]])]]),
			loaduser: () => {},
		});
		user.initwebsocket(true);
		const first = FakeWebSocket.sockets[0];
		await resumeOn(first);
		user.getmembers();
		await vi.advanceTimersByTimeAsync(20);
		expect(first.sent.filter((m) => m.op === 8)).toHaveLength(1);

		first.emit("close", {code: 1006});
		const second = FakeWebSocket.sockets[1];
		// The abandoned lookup's own re-ask comes due while the new socket is still connecting
		// (a send then would throw); it must wait for the resume instead.
		await vi.advanceTimersByTimeAsync(20);
		expect(second.sent).toEqual([]);
		await resumeOn(second);
		await vi.advanceTimersByTimeAsync(20);

		expect(second.sent.filter((m) => m.op === 8)).toHaveLength(1);
		expect(second.sent.find((m) => m.op === 8)).toMatchObject({
			d: {guild_id: "g1", user_ids: ["u1"]},
		});
	});

	describe("a server-requested reconnect", () => {
		// The give-up path draws into the loading overlay.
		beforeEach(async () => {
			await I18n.done;
			for (const id of ["loading", "load-desc"]) {
				const div = document.createElement("div");
				div.id = id;
				document.body.append(div);
			}
		});
		afterEach(() => {
			document.getElementById("loading")?.remove();
			document.getElementById("load-desc")?.remove();
		});

		/** A resumed session whose give-up path only records that it gave up. */
		async function resumedUser() {
			const user = sessionUser();
			Object.assign(user, {
				loaduser: () => {},
				unload: vi.fn(),
				// A close abandons the member lookups in flight.
				fetchingmembers: new Map(),
				memberLookupDrops: new Map(),
				noncemap: new Map(),
				noncebuild: new Map(),
				waitingmembers: new Map(),
			});
			user.initwebsocket(true);
			const ws = FakeWebSocket.sockets[0];
			await resumeOn(ws);
			return {user, ws};
		}

		it("a server shutting down (op 7, then close 1000) is resumed, not given up on", async () => {
			const {user, ws} = await resumedUser();

			ws.emit("message", {data: JSON.stringify({op: 7, s: 43, d: 1000})});
			await vi.advanceTimersByTimeAsync(0);
			ws.emit("close", {code: 1000});
			await vi.advanceTimersByTimeAsync(0);

			expect(FakeWebSocket.sockets).toHaveLength(2);
			await resumeOn(FakeWebSocket.sockets[1]);
			expect(FakeWebSocket.sockets[1].sent.find((m) => m.op === 6)).toMatchObject({
				d: {session_id: "sess-1"},
			});
			expect(user.unload).not.toHaveBeenCalled();
		});

		it("op 7 closes the socket itself, for a server that waits for the client to go", async () => {
			const {ws} = await resumedUser();

			ws.emit("message", {data: JSON.stringify({op: 7, d: null})});
			await vi.advanceTimersByTimeAsync(0);

			expect(ws.closed).toBe(4000);
		});

		it("an account switched away from leaves the screen to the new account when its socket closes", async () => {
			const {user, ws} = await resumedUser();
			// The switch: the old account is unloaded and marked swapped; the new one loads.
			user.swapped = true;
			const loading = document.getElementById("loading")!;
			const loadDesc = document.getElementById("load-desc")!;
			loadDesc.textContent = "loaded";

			ws.emit("close", {code: 4040});
			await vi.advanceTimersByTimeAsync(0);

			expect(user.unload).not.toHaveBeenCalled();
			expect(loading.classList.contains("loading")).toBe(false);
			expect(loadDesc.textContent).toBe("loaded");
		});

		// A server restart: the long session's resume failed (errorBackoff 1), so this drop takes
		// the backoff path, and the fresh IDENTIFY after it may meet a 4004.
		it("a connection that stayed up 20 s, closing on the backoff path, re-arms the 4004 auto-retry (TASK-173)", async () => {
			const {user, ws} = await resumedUser();
			user.gatewayAuthRetried = true; // An earlier 4004 spent the automatic retry.
			user.connectionSucceed = Date.now() - GOOD_CONNECTION_MS * 3;
			user.errorBackoff = 1;

			ws.emit("close", {code: 1006});
			await vi.advanceTimersByTimeAsync(0);

			expect(user.unload).toHaveBeenCalled(); // the backoff path, not the quick retry
			expect(user.gatewayAuthRetried).toBe(false);
			expect(user.errorBackoff).toBe(0);
			expect(user.connectionSucceed).toBe(0);
		});

		it("flapping fast-retry sockets do not accumulate into a good connection or re-arm 4004 retry (TASK-185)", async () => {
			const {user, ws: wsA} = await resumedUser();
			vi.spyOn(user, "gottenReady").mockImplementation(async () => {
				user.errorBackoff = 0;
			});
			user.gatewayAuthRetried = true;

			// Socket A gets a heartbeat ACK, stays up 8 s (< GOOD_CONNECTION_MS), then drops.
			wsA.emit("message", {data: JSON.stringify({op: 11, d: null})});
			await vi.advanceTimersByTimeAsync(8_000);
			wsA.emit("close", {code: 1006});
			await vi.advanceTimersByTimeAsync(0);
			// Fast-retry clears the previous socket's uptime measure so the next socket starts fresh.
			expect(user.connectionSucceed).toBe(0);
			expect(user.gatewayAuthRetried).toBe(true);

			// Socket B receives READY (resetting errorBackoff), stays up 8 s with its own ACK, drops.
			const wsB = FakeWebSocket.sockets[1];
			wsB.emit("open", {});
			wsB.emit("message", {data: JSON.stringify({op: 0, t: "READY", s: 1, d: {}})});
			wsB.emit("message", {data: JSON.stringify({op: 11, d: null})});
			await vi.advanceTimersByTimeAsync(8_000);
			wsB.emit("close", {code: 1006});
			await vi.advanceTimersByTimeAsync(0);

			// Socket C receives READY (no ACK), stays up 8 s (24 s total since A's ACK > 20 s), drops.
			const wsC = FakeWebSocket.sockets[2];
			wsC.emit("open", {});
			wsC.emit("message", {data: JSON.stringify({op: 0, t: "READY", s: 2, d: {}})});
			await vi.advanceTimersByTimeAsync(8_000);
			wsC.emit("close", {code: 1006});
			await vi.advanceTimersByTimeAsync(0);

			// Socket D (fast-retry) immediately drops on the backoff path: none of A/B/C lasted 20 s.
			const wsD = FakeWebSocket.sockets[3];
			wsD.emit("close", {code: 1006});
			await vi.advanceTimersByTimeAsync(0);

			expect(user.unload).toHaveBeenCalled();
			expect(user.errorBackoff).toBe(2);
			expect(user.gatewayAuthRetried).toBe(true);
		});

		it("a socket flapping with READY for > 20 s then closing 4004 does not re-arm 4004 retry (TASK-185)", async () => {
			const {user, ws: wsA} = await resumedUser();
			vi.spyOn(user, "gottenReady").mockImplementation(async () => {
				user.errorBackoff = 0;
			});
			const authFailed = vi.spyOn(user, "gatewayAuthFailed");
			user.gatewayAuthRetried = true;
			user.identifiedToken = "t";
			user.info = {api: "https://flap.test/api/v9"};
			user.headers = {};

			// Socket A gets op 11 ACK, stays up 8 s (< 20 s), drops on fast-retry.
			wsA.emit("message", {data: JSON.stringify({op: 11, d: null})});
			await vi.advanceTimersByTimeAsync(8_000);
			wsA.emit("close", {code: 1006});
			await vi.advanceTimersByTimeAsync(0);

			// Socket B gets READY (no op 11 ACK) and sits 15 s (23 s since A's ACK > 20 s), then 4004.
			const wsB = FakeWebSocket.sockets[1];
			wsB.emit("open", {});
			wsB.emit("message", {data: JSON.stringify({op: 0, t: "READY", s: 1, d: {}})});
			await vi.advanceTimersByTimeAsync(15_000);
			wsB.emit("close", {code: 4004});
			await vi.advanceTimersByTimeAsync(0);

			expect(authFailed).toHaveBeenCalledTimes(1);
			expect(user.gatewayAuthRetried).toBe(true);
		});

		it("a failed fast-retry after a long healthy session keeps the 0.2 s backoff and re-arms 4004 retry once (TASK-185)", async () => {
			const {user, ws: wsA} = await resumedUser();
			user.gatewayAuthRetried = true;

			// Socket A stayed up past GOOD_CONNECTION_MS, then drops on fast-retry.
			wsA.emit("message", {data: JSON.stringify({op: 11, d: null})});
			await vi.advanceTimersByTimeAsync(GOOD_CONNECTION_MS + 5_000);
			wsA.emit("close", {code: 1006});
			await vi.advanceTimersByTimeAsync(0);

			expect(user.connectionSucceed).toBe(0);
			expect(user.gatewayAuthRetried).toBe(false);
			expect(user.errorBackoff).toBe(1);

			// Socket B (the fast-retry) fails immediately: carries A's good verdict -> 0.2 s backoff (0).
			const wsB = FakeWebSocket.sockets[1];
			wsB.emit("close", {code: 1006});
			await vi.advanceTimersByTimeAsync(0);

			expect(user.unload).toHaveBeenCalledTimes(1);
			expect(user.errorBackoff).toBe(0);

			// The carried verdict was spent: the scheduled retry (C) failing its fast-retry (D) backs off.
			await vi.advanceTimersByTimeAsync(200);
			const wsC = FakeWebSocket.sockets[2];
			wsC.emit("close", {code: 1006});
			await vi.advanceTimersByTimeAsync(0);
			const wsD = FakeWebSocket.sockets[3];
			wsD.emit("close", {code: 1006});
			await vi.advanceTimersByTimeAsync(0);

			expect(user.errorBackoff).toBe(2);
		});

		it("a fast-retry that settles on RESUMED drops the previous socket's carried good verdict (TASK-185)", async () => {
			const {user, ws: wsA} = await resumedUser();

			// Socket A earned a good connection, then drops on fast-retry.
			wsA.emit("message", {data: JSON.stringify({op: 11, d: null})});
			await vi.advanceTimersByTimeAsync(GOOD_CONNECTION_MS + 5_000);
			wsA.emit("close", {code: 1006});
			await vi.advanceTimersByTimeAsync(0);

			// Socket B resumes (settling the fast-retry), then dies after only 1 s without its own 20 s.
			const wsB = FakeWebSocket.sockets[1];
			await resumeOn(wsB);
			await vi.advanceTimersByTimeAsync(1_000);
			wsB.emit("close", {code: 1006});
			await vi.advanceTimersByTimeAsync(0);

			// Socket C (B's fast-retry) fails immediately: A's old verdict must NOT survive past B's RESUMED.
			const wsC = FakeWebSocket.sockets[2];
			wsC.emit("close", {code: 1006});
			await vi.advanceTimersByTimeAsync(0);

			expect(user.errorBackoff).toBe(2);
		});

		it("op 9 followed by server close 4006 (SB_SESSION_REMOVE) backs off and re-identifies (TASK-67 G7)", async () => {
			const {user, ws} = await resumedUser();

			ws.emit("message", {data: JSON.stringify({op: 9, d: false})});
			await vi.advanceTimersByTimeAsync(0);
			expect(ws.closed).toBe(4041);

			ws.emit("close", {code: 4006});
			await vi.advanceTimersByTimeAsync(0);
			expect(user.unload).toHaveBeenCalledTimes(1);
			expect(document.getElementById("load-desc")!.textContent).not.toBe(I18n.unableToConnect());
			// Backoff path (errorBackoff 0 -> 1 = 3.0 s), not 0 ms fast-retry.
			expect(FakeWebSocket.sockets).toHaveLength(1);

			await vi.advanceTimersByTimeAsync(3_000);
			expect(FakeWebSocket.sockets).toHaveLength(2);
			const retry = FakeWebSocket.sockets[1];
			retry.emit("open", {});
			expect(retry.sent.find((m) => m.op === 2)).toBeDefined();
			expect(retry.sent.find((m) => m.op === 6)).toBeUndefined();
		});

		it("op 9 followed by client close 4041 backs off and sends IDENTIFY (TASK-67 G7)", async () => {
			const {user, ws} = await resumedUser();

			ws.emit("message", {data: JSON.stringify({op: 9, d: false})});
			await vi.advanceTimersByTimeAsync(0);
			ws.emit("close", {code: 4041});
			await vi.advanceTimersByTimeAsync(3_000);

			expect(user.unload).toHaveBeenCalledTimes(1);
			expect(FakeWebSocket.sockets).toHaveLength(2);
			const retry = FakeWebSocket.sockets[1];
			retry.emit("open", {});
			expect(retry.sent.find((m) => m.op === 2)).toBeDefined();
			expect(retry.sent.find((m) => m.op === 6)).toBeUndefined();
		});

		it("op 9 followed by transport close 1006 backs off and re-identifies (TASK-246)", async () => {
			const {user, ws} = await resumedUser();

			ws.emit("message", {data: JSON.stringify({op: 9, d: false})});
			await vi.advanceTimersByTimeAsync(0);
			expect(ws.closed).toBe(4041);

			// Transport drops before the client's 4041 close handshake completes.
			ws.emit("close", {code: 1006});
			await vi.advanceTimersByTimeAsync(0);
			expect(user.unload).toHaveBeenCalledTimes(1);
			expect(user.errorBackoff).toBe(1);
			expect(document.getElementById("load-desc")!.textContent).not.toBe(I18n.unableToConnect());
			// Backoff path (3.0 s), not 0 ms fast-retry.
			expect(FakeWebSocket.sockets).toHaveLength(1);

			await vi.advanceTimersByTimeAsync(3_000);
			expect(FakeWebSocket.sockets).toHaveLength(2);
			const retry = FakeWebSocket.sockets[1];
			retry.emit("open", {});
			expect(retry.sent.find((m) => m.op === 2)).toBeDefined();
			expect(retry.sent.find((m) => m.op === 6)).toBeUndefined();
		});

		it("standalone close 4006 (SB_SESSION_REMOVE) forgets the session and re-identifies (TASK-67 G7)", async () => {
			const {user, ws} = await resumedUser();

			ws.emit("close", {code: 4006});
			await vi.advanceTimersByTimeAsync(0);

			expect(user.session_id).toBeUndefined();
			expect(user.resume_gateway_url).toBeUndefined();
			expect(FakeWebSocket.sockets).toHaveLength(2);
			const retry = FakeWebSocket.sockets[1];
			retry.emit("open", {});
			expect(retry.sent.find((m) => m.op === 2)).toBeDefined();
			expect(retry.sent.find((m) => m.op === 6)).toBeUndefined();
		});

		it("close 4007 and 4009 forget the session so the retry sends IDENTIFY instead of looping RESUME (TASK-67 G7)", async () => {
			for (const code of [4007, 4009]) {
				FakeWebSocket.sockets = [];
				const {user, ws} = await resumedUser();

				ws.emit("close", {code});
				await vi.advanceTimersByTimeAsync(0);

				expect(user.session_id).toBeUndefined();
				expect(user.resume_gateway_url).toBeUndefined();
				expect(FakeWebSocket.sockets).toHaveLength(2);
				const retry = FakeWebSocket.sockets[1];
				retry.emit("open", {});
				expect(retry.sent.find((m) => m.op === 2)).toBeDefined();
				expect(retry.sent.find((m) => m.op === 6)).toBeUndefined();
			}
		});

		it("repeated op 9 on IDENTIFY backs off progressively instead of resetting errorBackoff (TASK-67 G7)", async () => {
			const user = gatewayUser();
			Object.assign(user, {
				loaduser: () => {},
				unload: vi.fn(),
			});
			void user.initwebsocket();
			const ws0 = FakeWebSocket.sockets[0];
			ws0.emit("open", {});
			ws0.emit("message", {data: JSON.stringify({op: 9, d: false})});
			await vi.advanceTimersByTimeAsync(0);
			ws0.emit("close", {code: 4041});
			await vi.advanceTimersByTimeAsync(0);
			expect(user.errorBackoff).toBe(1);

			await vi.advanceTimersByTimeAsync(3_000);
			const ws1 = FakeWebSocket.sockets[1];
			expect(ws1).toBeDefined();
			ws1.emit("open", {});
			ws1.emit("message", {data: JSON.stringify({op: 9, d: false})});
			await vi.advanceTimersByTimeAsync(0);
			ws1.emit("close", {code: 4041});
			await vi.advanceTimersByTimeAsync(0);

			expect(user.errorBackoff).toBe(2);
		});

		it("terminal close codes (4010-4014, 4040) stop reconnecting and zero connectionSucceed (TASK-67 G7)", async () => {
			for (const code of [4010, 4011, 4012, 4013, 4014, 4040]) {
				FakeWebSocket.sockets = [];
				const {user, ws} = await resumedUser();
				user.connectionSucceed = Date.now();

				ws.emit("close", {code});
				await vi.advanceTimersByTimeAsync(60_000);

				expect(FakeWebSocket.sockets).toHaveLength(1);
				expect(document.getElementById("load-desc")!.textContent).toBe(I18n.unableToConnect());
				expect(user.connectionSucceed).toBe(0);
			}
		});
	});

	it("READY alone leaves a spent 4004 auto-retry spent (TASK-173)", async () => {
		const user = sessionUser();
		vi.spyOn(user, "gottenReady").mockResolvedValue(undefined as never);
		user.gatewayAuthRetried = true;

		await user.handleEvent({op: 0, t: "READY", d: {}} as never);

		expect(user.gottenReady).toHaveBeenCalled();
		expect(user.gatewayAuthRetried).toBe(true);
	});
});
