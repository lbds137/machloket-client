import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first) — same bootstrap as the other suites.
await import("./localuser");
const {FakeWebSocket, gatewayUser} = await import("./test/gateway");

describe("gateway heartbeat and watchdog", () => {
	beforeEach(() => {
		FakeWebSocket.sockets = [];
		vi.stubGlobal("WebSocket", FakeWebSocket);
		vi.useFakeTimers();
	});
	afterEach(() => {
		vi.unstubAllGlobals();
		vi.useRealTimers();
	});

	/** A user mid-session with a resumable session (gatewayUser already provides the member maps). */
	function sessionUser() {
		const user = gatewayUser();
		user.session_id = "sess-1";
		user.resume_gateway_url = "wss://resume.test";
		user.loaduser = () => {};
		return user;
	}

	/** Opens a socket and hands it HELLO with a 5s heartbeat interval (few timer fires per
	 * advance keeps the fake-clock run fast and deterministic). The listener's send rides a
	 * microtask chain, so the flush matters. */
	async function connect(user: ReturnType<typeof gatewayUser>) {
		user.initwebsocket();
		const ws = FakeWebSocket.sockets[0];
		ws.emit("open", {});
		ws.emit("message", {data: JSON.stringify({op: 10, d: {heartbeat_interval: 5000}})});
		await vi.advanceTimersByTimeAsync(0);
		return ws;
	}

	it("heartbeats keep their own schedule — no ACK needed for the next one", async () => {
		const ws = await connect(gatewayUser());
		// HELLO sends the first beat immediately…
		expect(ws.sent.filter((m) => m.op === 1)).toHaveLength(1);
		// …and three intervals pass with NO op 11 ever; the scheduled beats are op-40 QoS.
		await vi.advanceTimersByTimeAsync(15_000);
		expect(ws.sent.filter((m) => m.op === 1)).toHaveLength(1);
		expect(ws.sent.filter((m) => m.op === 40)).toHaveLength(3);
		expect(ws.sent.find((m) => m.op === 40)).toMatchObject({
			d: {seq: 0, qos: {ver: 27, active: expect.any(Boolean), reasons: expect.any(Array)}},
		});
	});

	it("a second HELLO on the same socket replaces the heartbeat timer instead of stacking intervals", async () => {
		const ws = await connect(gatewayUser());
		ws.emit("message", {data: JSON.stringify({op: 10, d: {heartbeat_interval: 5000}})});
		await vi.advanceTimersByTimeAsync(0);
		await vi.advanceTimersByTimeAsync(15_000);
		expect(ws.sent.filter((m) => m.op === 40)).toHaveLength(3);
	});

	it("a Discord-shaped ACK (d: null) still marks the connection good", async () => {
		const user = gatewayUser();
		const ws = await connect(user);
		ws.emit("message", {data: JSON.stringify({op: 11, d: null})});
		await vi.advanceTimersByTimeAsync(0);
		expect(user.connectionSucceed).not.toBe(0);
	});

	it("an ACKed beat schedules nothing — one beat per interval, however long it runs", async () => {
		const ws = await connect(gatewayUser());
		// The fork ACKs op 1 AND op 40 (both reach onHeartbeat, each a DB write), so an op-11
		// handler that answers with another beat starts one more chain every interval.
		let acked = 0;
		const ackEveryBeat = () => {
			const beats = ws.sent.filter((m) => m.op === 1 || m.op === 40).length;
			// `d: {}` is the fork's exact ACK — handleEvent reads `d._trace` before the op branch.
			for (; acked < beats; acked++) {
				ws.emit("message", {data: JSON.stringify({op: 11, d: {}})});
			}
		};
		ackEveryBeat();
		const perInterval: number[] = [];
		for (let i = 0; i < 8; i++) {
			const before = ws.sent.length;
			await vi.advanceTimersByTimeAsync(5000);
			perInterval.push(ws.sent.length - before);
			ackEveryBeat();
		}
		expect(perInterval).toEqual([1, 1, 1, 1, 1, 1, 1, 1]);
	});

	it("silence past the deadline closes the zombie so the reconnect path runs", async () => {
		const ws = await connect(gatewayUser());
		// The watchdog's floor is 30s and the check is strict — 40s of unanswered silence.
		await vi.advanceTimersByTimeAsync(40_000);
		expect(ws.closed).toBe(4000);
	});

	it("an arriving frame pushes the deadline back", async () => {
		const ws = await connect(gatewayUser());
		await vi.advanceTimersByTimeAsync(20_000);
		ws.emit("message", {data: JSON.stringify({op: 11, d: null})});
		await vi.advanceTimersByTimeAsync(20_000);
		// 20s of silence since the last frame: still open.
		expect(ws.closed).toBeUndefined();
		await vi.advanceTimersByTimeAsync(15_000);
		expect(ws.closed).toBe(4000);
	});

	it("a HELLO without a heartbeat interval still arms a working watchdog", async () => {
		const user = gatewayUser();
		user.initwebsocket();
		const ws = FakeWebSocket.sockets[0];
		ws.emit("open", {});
		// No heartbeat_interval in HELLO: the default (41.25s) must keep the timers sane —
		// not ~4ms spam, not NaN that never fires.
		ws.emit("message", {data: JSON.stringify({op: 10, d: {}})});
		await vi.advanceTimersByTimeAsync(0);
		expect(ws.sent.filter((m) => m.op === 1)).toHaveLength(1);
		// The deadline is 2×41.25s = 82.5s and the check is strict; the next watchdog tick
		// after that lands at 123.75s.
		await vi.advanceTimersByTimeAsync(130_000);
		expect(ws.closed).toBe(4000);
	});

	it("out-of-range HELLO heartbeat intervals are bounded to [5s, 120s]", async () => {
		const timers = vi.spyOn(globalThis, "setInterval");
		try {
			for (const value of [1, -5, "abc", 2 ** 31]) {
				FakeWebSocket.sockets = [];
				const user = gatewayUser();
				user.initwebsocket();
				const ws = FakeWebSocket.sockets[0];
				ws.emit("open", {});
				// The armed delay must stay within [5s, 120s] — never tiny, negative, NaN, or
				// 32-bit overflow. The tiny case also pins the floor: first op-40 at 5000ms.
				ws.emit("message", {data: JSON.stringify({op: 10, d: {heartbeat_interval: value}})});
				const armed = timers.mock.calls.length;
				await vi.advanceTimersByTimeAsync(0);
				expect(ws.sent.filter((m) => m.op === 1)).toHaveLength(1);
				const beatDelay = (timers.mock.calls[armed] as [unknown, number])[1];
				expect(beatDelay).toBeGreaterThanOrEqual(5_000);
				expect(beatDelay).toBeLessThanOrEqual(120_000);
				if (value === 1) {
					await vi.advanceTimersByTimeAsync(4_999);
					expect(ws.sent.filter((m) => m.op === 40)).toHaveLength(0);
					await vi.advanceTimersByTimeAsync(1);
					expect(ws.sent.filter((m) => m.op === 40)).toHaveLength(1);
				}
			}
		} finally {
			timers.mockRestore();
		}
	});

	it("a socket whose HELLO never comes is closed and replaced", async () => {
		const user = gatewayUser();
		void user.initwebsocket();
		const A = FakeWebSocket.sockets[0];
		A.emit("open", {});
		// The watchdog arms only at HELLO; before it, a 30s deadline is all that stands
		// between a silent server and a splash that never lifts.
		await vi.advanceTimersByTimeAsync(29_000);
		expect(A.closed).toBeUndefined();
		await vi.advanceTimersByTimeAsync(2_000);
		expect(A.closed).toBe(4000);
		expect(FakeWebSocket.sockets).toHaveLength(2);
		expect(user.ws).toBe(FakeWebSocket.sockets[1]);
	});

	it("a HELLO that arrives in time leaves the socket alone", async () => {
		const ws = await connect(gatewayUser());
		// Frames keep coming, so the watchdog stays quiet; only a leftover HELLO deadline
		// could close it.
		for (let t = 0; t < 60_000; t += 4_000) {
			await vi.advanceTimersByTimeAsync(4_000);
			ws.emit("message", {data: JSON.stringify({op: 11, d: null})});
		}
		expect(ws.closed).toBeUndefined();
	});

	it("a replaced socket's late HELLO doesn't call off its replacement's deadline", async () => {
		const user = gatewayUser();
		void user.initwebsocket();
		const A = FakeWebSocket.sockets[0];
		await vi.advanceTimersByTimeAsync(31_000);
		const B = FakeWebSocket.sockets[1];
		expect(user.ws).toBe(B);
		// A's HELLO finally shows up after A was given up on.
		A.emit("open", {});
		A.emit("message", {data: JSON.stringify({op: 10, d: {heartbeat_interval: 5000}})});
		await vi.advanceTimersByTimeAsync(0);
		B.emit("open", {});
		// B's failure is the second in a row, so the close path would take the backoff branch
		// (splash DOM this harness doesn't build); recording the call is all this test needs.
		const socketClosed = vi.fn();
		user.socketClosed = socketClosed;
		await vi.advanceTimersByTimeAsync(31_000);
		expect(B.closed).toBe(4000);
		expect(socketClosed).toHaveBeenCalledWith(B, 4000);
	});

	it("an old socket's deadline doesn't close the socket that replaced it", async () => {
		const user = gatewayUser();
		void user.initwebsocket();
		await vi.advanceTimersByTimeAsync(10_000);
		// A new connection starts before the first one's deadline (an account reconnect).
		void user.initwebsocket();
		const B = FakeWebSocket.sockets[1];
		B.emit("open", {});
		B.emit("message", {data: JSON.stringify({op: 10, d: {heartbeat_interval: 5000}})});
		await vi.advanceTimersByTimeAsync(0);
		// Past the first socket's 30s mark; B is talking.
		for (let t = 0; t < 28_000; t += 4_000) {
			await vi.advanceTimersByTimeAsync(4_000);
			B.emit("message", {data: JSON.stringify({op: 11, d: null})});
		}
		expect(B.closed).toBeUndefined();
		expect(user.ws).toBe(B);
	});

	it("a gateway URL the browser refuses goes to the reconnect path, not a rejection", async () => {
		const user = gatewayUser();
		const loaduser = vi.fn();
		user.loaduser = loaduser;
		let refused = false;
		vi.stubGlobal(
			"WebSocket",
			class extends FakeWebSocket {
				constructor(url: string) {
					// The first construction throws, as the browser does on a malformed URL.
					if (!refused) {
						refused = true;
						throw new DOMException("bad url", "SyntaxError");
					}
					super(url);
				}
			},
		);
		let outcome = "pending";
		user.initwebsocket().then(
			() => (outcome = "resolved"),
			() => (outcome = "rejected"),
		);
		await vi.advanceTimersByTimeAsync(0);
		// The startup chain builds the app on resolve: a socket that never existed must not
		// resolve it, and a rejection would go unhandled at every caller.
		expect(outcome).toBe("pending");
		expect(loaduser).not.toHaveBeenCalled();
		// The close path's first retry runs at once and gets a socket.
		expect(FakeWebSocket.sockets).toHaveLength(1);
		expect(user.ws).toBe(FakeWebSocket.sockets[0]);
		expect(user.errorBackoff).toBe(1);
	});

	it("a browser without DecompressionStream connects uncompressed", async () => {
		const saved = Object.getOwnPropertyDescriptor(globalThis, "DecompressionStream");
		// Deleting it (not stubbing undefined) makes the bare identifier a ReferenceError.
		delete (globalThis as {DecompressionStream?: unknown}).DecompressionStream;
		try {
			const user = gatewayUser();
			void user.initwebsocket();
			const ws = FakeWebSocket.sockets[0];
			expect(ws).toBeDefined();
			expect(ws.url).not.toContain("compress");
			ws.emit("open", {});
			expect(ws.sent.find((m) => m.op === 2)).toMatchObject({d: {compress: false}});
		} finally {
			if (saved) Object.defineProperty(globalThis, "DecompressionStream", saved);
		}
		expect(typeof DecompressionStream).toBe("function");
	});

	it("a watchdog kill reconnects immediately; the browser's late close event is ignored", async () => {
		const user = sessionUser();
		user.initwebsocket(true);
		const A = FakeWebSocket.sockets[0];
		A.emit("open", {});
		A.emit("message", {data: JSON.stringify({op: 10, d: {heartbeat_interval: 5000}})});
		await vi.advanceTimersByTimeAsync(0);

		// Past the 30s silence floor the next watchdog tick lands at 35s.
		await vi.advanceTimersByTimeAsync(40_000);
		// The reconnect already ran — no close event needed.
		expect(FakeWebSocket.sockets).toHaveLength(2);
		const B = FakeWebSocket.sockets[1];
		expect(user.ws).toBe(B);
		B.emit("open", {});
		await vi.advanceTimersByTimeAsync(0);
		// The session survived the kill: B resumes it.
		expect(B.sent.find((m) => m.op === 6)).toMatchObject({d: {session_id: "sess-1"}});

		// The browser's close handshake for the watchdog-killed socket arrives late.
		A.emit("close", {code: 4000});
		await vi.advanceTimersByTimeAsync(0);

		expect(FakeWebSocket.sockets).toHaveLength(2);
		expect(user.ws).toBe(B);
		expect(user.errorBackoff).toBe(1);
		expect(user.heartbeatTimer).toBeUndefined();
	});

	it("enables zlib-stream compression by default and respects gatewayCompression=true to disable it", () => {
		localStorage.removeItem("developerSettings");
		const user = gatewayUser();
		const user2 = gatewayUser();
		try {
			void user.initwebsocket();
			const ws = FakeWebSocket.sockets[0];
			expect(ws.url).toContain("compress=zlib-stream");
			ws.emit("open", {});
			expect(ws.sent.find((m) => m.op === 2)).toMatchObject({d: {compress: true}});

			localStorage.setItem("developerSettings", JSON.stringify({gatewayCompression: true}));
			void user2.initwebsocket();
			const ws2 = FakeWebSocket.sockets[1];
			expect(ws2.url).not.toContain("compress");
			ws2.emit("open", {});
			expect(ws2.sent.find((m) => m.op === 2)).toMatchObject({d: {compress: false}});
		} finally {
			user.stopHeartbeat();
			user2.stopHeartbeat();
			localStorage.removeItem("developerSettings");
		}
	});

	it("closes and reconnects when a corrupt zlib-stream binary frame breaks decompression", async () => {
		vi.useRealTimers();
		localStorage.removeItem("developerSettings");
		const user = gatewayUser();
		const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
		try {
			void user.initwebsocket();
			const ws = FakeWebSocket.sockets[0];
			expect(ws.url).toContain("compress=zlib-stream");

			// Invalid zlib header followed by a sync-flush trailer triggers inflate failure.
			const corrupt = new Uint8Array([0xff, 0xff, 0xff, 0xff, 0x00, 0x00, 0xff, 0xff]);
			ws.emit("message", {data: new Blob([corrupt])});

			await vi.waitFor(
				() => {
					expect(ws.closed).toBe(4000);
					expect(FakeWebSocket.sockets.length).toBeGreaterThanOrEqual(2);
					expect(user.ws).toBe(FakeWebSocket.sockets[1]);
				},
				{timeout: 2000},
			);
		} finally {
			errSpy.mockRestore();
			user.stopHeartbeat();
			localStorage.removeItem("developerSettings");
		}
	});

	it("decompresses zlib-stream frames even when the 00 00 ff ff flush trailer splits across chunks", async () => {
		vi.useRealTimers();
		localStorage.removeItem("developerSettings");
		const user = gatewayUser();
		try {
			const events: string[] = [];
			user.handleEvent = async (ev: {op: number; t?: string}) => {
				if (ev.t) events.push(ev.t);
				await Promise.resolve();
			};
			const ready = user.initwebsocket();
			const ws = FakeWebSocket.sockets[0];
			expect(ws.url).toContain("compress=zlib-stream");

			// Two back-to-back JSON objects inside one stored deflate frame with a split flush trailer
			// (the second chunk arrives as an ArrayBuffer to cover both binary event shapes).
			const body = new TextEncoder().encode(
				JSON.stringify({op: 0, t: "READY", d: {note: 'brace } and quote "'}}) +
					JSON.stringify({op: 0, t: "GUILD_CREATE", d: {}}),
			);
			const len = body.length;
			const nlen = ~len & 0xffff;
			const frame = new Uint8Array(2 + 5 + len + 4);
			frame.set([0x78, 0x9c, 0x00, len & 0xff, (len >> 8) & 0xff, nlen & 0xff, (nlen >> 8) & 0xff]);
			frame.set(body, 7);
			frame.set([0x00, 0x00, 0xff, 0xff], 7 + len);

			const split = frame.length - 2;
			ws.emit("message", {data: new Blob([frame.slice(0, split)])});
			ws.emit("message", {data: frame.slice(split).buffer});

			await Promise.race([
				ready,
				new Promise((_, rej) =>
					setTimeout(() => rej(new Error("timed out waiting for READY")), 2000),
				),
			]);
			await vi.waitFor(() => expect(events).toEqual(["READY", "GUILD_CREATE"]));
		} finally {
			user.stopHeartbeat();
			localStorage.removeItem("developerSettings");
		}
	});

	function buildStoredDeflateMessage(
		body: Uint8Array,
		includeZlibHeader: boolean,
	): Uint8Array<ArrayBuffer> {
		// Split payload into <= 32 KB non-final RFC 1951 stored deflate blocks, then append sync flush.
		const blockMax = 32_768;
		const chunks: Uint8Array[] = [];
		if (includeZlibHeader) chunks.push(new Uint8Array([0x78, 0x9c]));
		for (let offset = 0; offset < body.length; offset += blockMax) {
			const slice = body.subarray(offset, offset + blockMax);
			const len = slice.length;
			const nlen = ~len & 0xffff;
			const header = new Uint8Array([
				0x00,
				len & 0xff,
				(len >> 8) & 0xff,
				nlen & 0xff,
				(nlen >> 8) & 0xff,
			]);
			chunks.push(header, slice);
		}
		// Z_SYNC_FLUSH emits an empty non-final stored block: 00 00 00 ff ff (last 4 bytes are 00 00 ff ff).
		chunks.push(new Uint8Array([0x00, 0x00, 0x00, 0xff, 0xff]));
		const total = chunks.reduce((sum, c) => sum + c.length, 0);
		const out = new Uint8Array(total);
		let pos = 0;
		for (const c of chunks) {
			out.set(c, pos);
			pos += c.length;
		}
		return out;
	}

	it("decodes a large first READY payload across multiple stored deflate blocks and binary socket frames", async () => {
		vi.useRealTimers();
		localStorage.removeItem("developerSettings");
		const user = gatewayUser();
		try {
			const received: {op: number; t?: string; d?: Record<string, unknown>}[] = [];
			user.handleEvent = async (ev: {op: number; t?: string; d?: Record<string, unknown>}) => {
				received.push(ev);
				await Promise.resolve();
			};
			const ready = user.initwebsocket();
			const ws = FakeWebSocket.sockets[0];
			expect(ws.url).toContain("compress=zlib-stream");

			const encoder = new TextEncoder();
			const helloBytes = buildStoredDeflateMessage(
				encoder.encode(JSON.stringify({op: 10, d: {heartbeat_interval: 60_000}})),
				true,
			);
			const sample = '😀 מחלוקת 漢 brace } and { and quote " and backslash \\ ';
			const bigText = sample.repeat(3000); // > 180 KB UTF-8
			expect(encoder.encode(bigText).length).toBeGreaterThan(160_000);

			const readyPayload = {
				op: 0,
				t: "READY",
				d: {session_id: "sess-big", note: bigText, marker: 'end-of-ready } { \\ "'},
			};
			const readyBytes = buildStoredDeflateMessage(
				encoder.encode(JSON.stringify(readyPayload)),
				false,
			);
			const guildPayload = {op: 0, t: "GUILD_CREATE", d: {id: "g-after", name: "מחלוקת 😀"}};
			const guildBytes = buildStoredDeflateMessage(
				encoder.encode(JSON.stringify(guildPayload)),
				false,
			);

			ws.emit("message", {data: new Blob([helloBytes])});

			// Split READY across 5 binary socket frames, mixing Blob and ArrayBuffer,
			// including a cut inside the 00 00 ff ff sync-flush trailer.
			const cuts = [
				Math.floor(readyBytes.length * 0.2),
				Math.floor(readyBytes.length * 0.45),
				Math.floor(readyBytes.length * 0.72),
				readyBytes.length - 2,
			];
			const starts = [0, ...cuts];
			const ends = [...cuts, readyBytes.length];
			for (let i = 0; i < starts.length; i++) {
				const part = readyBytes.slice(starts[i], ends[i]);
				ws.emit("message", {data: i % 2 === 0 ? new Blob([part]) : part.buffer});
			}
			ws.emit("message", {data: new Blob([guildBytes])});

			await Promise.race([
				ready,
				new Promise((_, rej) =>
					setTimeout(() => rej(new Error("timed out waiting for large READY")), 3000),
				),
			]);
			await vi.waitFor(() =>
				expect(received.map((e) => e.t ?? `op:${e.op}`)).toEqual([
					"op:10",
					"READY",
					"GUILD_CREATE",
				]),
			);
			expect(received[1].d?.note).toBe(bigText);
			expect(received[1].d?.marker).toBe('end-of-ready } { \\ "');
			expect(received[2].d?.name).toBe("מחלוקת 😀");
		} finally {
			user.stopHeartbeat();
			localStorage.removeItem("developerSettings");
		}
	});

	it("decodes a single JSON object cut across decompressed chunks on multi-byte UTF-8, braces, and escapes", async () => {
		vi.useRealTimers();
		localStorage.removeItem("developerSettings");
		const RealDS = globalThis.DecompressionStream;
		const encoder = new TextEncoder();
		const targetNote = '😀 מחלוקת } { " \\" \\\\" end';
		const readyJson = JSON.stringify({op: 0, t: "READY", d: {note: targetNote}});
		const guildJson = JSON.stringify({op: 0, t: "GUILD_CREATE", d: {id: "g-coalesced"}});
		const combinedBytes = encoder.encode(readyJson + guildJson);

		const findSeq = (haystack: Uint8Array, needle: Uint8Array, from = 0): number => {
			outer: for (let i = from; i <= haystack.length - needle.length; i++) {
				for (let j = 0; j < needle.length; j++) {
					if (haystack[i + j] !== needle[j]) continue outer;
				}
				return i;
			}
			return -1;
		};

		const emojiPos = findSeq(combinedBytes, encoder.encode("😀"));
		const hebrewPos = findSeq(combinedBytes, encoder.encode("מ"));
		const bracePos = findSeq(combinedBytes, encoder.encode("}"));
		const escQuotePos = findSeq(combinedBytes, encoder.encode('\\"'));
		const dblSlashQuotePos = findSeq(combinedBytes, encoder.encode('\\\\\\"'));
		expect(emojiPos).toBeGreaterThan(0);
		expect(hebrewPos).toBeGreaterThan(emojiPos);
		expect(bracePos).toBeGreaterThan(hebrewPos);
		expect(escQuotePos).toBeGreaterThan(bracePos);
		expect(dblSlashQuotePos).toBeGreaterThan(escQuotePos);

		// Worst-case cuts: mid 4-byte emoji, mid 2-byte char, right after `}` in string,
		// between `\` and `"` of `\"`, and between `\\` and `"` of `\\"`.
		const cutOffsets = [
			emojiPos + 2,
			hebrewPos + 1,
			bracePos + 1,
			escQuotePos + 1,
			dblSlashQuotePos + 2,
		];
		let emittedChunks = 0;

		class ChunkCuttingDecompressionStream {
			writable: WritableStream<BufferSource>;
			readable: ReadableStream<Uint8Array>;
			constructor(format: CompressionFormat) {
				const inner = new RealDS(format);
				let buf = new Uint8Array();
				let pos = 0;
				let nextCutIdx = 0;
				const slicer = new TransformStream<Uint8Array, Uint8Array>({
					transform(chunk, controller) {
						const merged = new Uint8Array(buf.length + chunk.length);
						merged.set(buf, 0);
						merged.set(chunk, buf.length);
						buf = merged;
						while (nextCutIdx < cutOffsets.length && cutOffsets[nextCutIdx] - pos <= buf.length) {
							const len = cutOffsets[nextCutIdx] - pos;
							if (len > 0) {
								controller.enqueue(buf.slice(0, len));
								emittedChunks++;
								buf = buf.slice(len);
								pos += len;
							}
							nextCutIdx++;
						}
						if (nextCutIdx >= cutOffsets.length && buf.length > 0) {
							controller.enqueue(buf);
							emittedChunks++;
							pos += buf.length;
							buf = new Uint8Array();
						}
					},
					flush(controller) {
						if (buf.length > 0) {
							controller.enqueue(buf);
							emittedChunks++;
							buf = new Uint8Array();
						}
					},
				});
				this.writable = inner.writable;
				this.readable = inner.readable.pipeThrough(slicer);
			}
		}

		globalThis.DecompressionStream =
			ChunkCuttingDecompressionStream as unknown as typeof DecompressionStream;
		const user = gatewayUser();
		try {
			const received: {op: number; t?: string; d?: Record<string, unknown>}[] = [];
			user.handleEvent = async (ev: {op: number; t?: string; d?: Record<string, unknown>}) => {
				received.push(ev);
				await Promise.resolve();
			};
			const ready = user.initwebsocket();
			const ws = FakeWebSocket.sockets[0];
			const frame = buildStoredDeflateMessage(combinedBytes, true);

			// Split compressed message across 4 binary socket frames too.
			const fCuts = [12, 37, frame.length - 2];
			const fStarts = [0, ...fCuts];
			const fEnds = [...fCuts, frame.length];
			for (let i = 0; i < fStarts.length; i++) {
				const part = frame.slice(fStarts[i], fEnds[i]);
				ws.emit("message", {data: i % 2 === 0 ? new Blob([part]) : part.buffer});
			}

			await Promise.race([
				ready,
				new Promise((_, rej) =>
					setTimeout(() => rej(new Error("timed out waiting for chunk-cut READY")), 2000),
				),
			]);
			await vi.waitFor(() => expect(received.map((e) => e.t)).toEqual(["READY", "GUILD_CREATE"]));
			expect(emittedChunks).toBeGreaterThanOrEqual(6);
			expect(received[0].d?.note).toBe(targetNote);
			expect(received[1].d?.id).toBe("g-coalesced");
		} finally {
			globalThis.DecompressionStream = RealDS;
			user.stopHeartbeat();
			localStorage.removeItem("developerSettings");
		}
	});
});
