import {afterEach, beforeEach, expect, it, vi} from "vitest";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first) — same bootstrap as the other suites.
await import("./localuser");
const {MEMBER_LOOKUP_TIMEOUT_MS} = await import("./localuser");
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

/** Answers the socket's RESUME the way Spacebar does once it has replayed what was missed. */
async function resumeOn(ws: InstanceType<typeof FakeWebSocket>) {
	ws.emit("open", {});
	ws.emit("message", {data: JSON.stringify({op: 0, t: "RESUMED", s: 42, d: {}})});
	await vi.advanceTimersByTimeAsync(0);
}

it("a guild's member lookup that keeps ending the connection is given up, not asked forever", async () => {
	const user = gatewayUser();
	const waiter = vi.fn();
	Object.assign(user, {
		session_id: "sess-1",
		resume_gateway_url: "wss://resume.test",
		lastSequence: 41,
		fetchingmembers: new Map(),
		memberLookupDrops: new Map(),
		noncemap: new Map(),
		noncebuild: new Map(),
		waitingmembers: new Map([["g1", new Map([["u1", waiter]])]]),
		loaduser: () => {},
	});
	user.initwebsocket(true);
	await resumeOn(FakeWebSocket.sockets[0]);
	user.getmembers();
	await vi.advanceTimersByTimeAsync(20);

	// The server answers that lookup by closing the socket (4000), every time it's asked.
	for (let round = 0; round < 4; round++) {
		const ws = FakeWebSocket.sockets.at(-1)!;
		if (!ws.sent.some((m) => m.op === 8)) break;
		ws.emit("close", {code: 4000});
		await vi.advanceTimersByTimeAsync(20);
		const next = FakeWebSocket.sockets.at(-1)!;
		if (next === ws) break;
		await resumeOn(next);
		// Each resume would reset the backoff; the client must stop re-asking on its own.
		user.errorBackoff = 0;
		await vi.advanceTimersByTimeAsync(20);
	}

	const lookups = FakeWebSocket.sockets.flatMap((ws) => ws.sent.filter((m) => m.op === 8));
	expect(lookups.length).toBeLessThanOrEqual(2);
	expect(waiter).toHaveBeenCalledWith(undefined);
	expect(user.waitingmembers.has("g1")).toBe(false);
});

it("drops that aren't in a row don't give a guild's lookups up", () => {
	const user = gatewayUser();
	const waiter = vi.fn();
	Object.assign(user, {
		fetchingmembers: new Map([["g1", true]]),
		memberLookupDrops: new Map(),
		noncemap: new Map(),
		noncebuild: new Map(),
		waitingmembers: new Map([["g1", new Map([["u1", waiter]])]]),
	});

	user.abandonMemberRequests(); // g1 in flight: one drop
	user.abandonMemberRequests(); // nothing in flight: the run is broken
	user.fetchingmembers.set("g1", true);
	user.abandonMemberRequests(); // g1 in flight again: one drop, not two

	expect(waiter).not.toHaveBeenCalled();
	expect(user.waitingmembers.has("g1")).toBe(true);
});

it("a deleted guild's queued member lookups settle as no member", () => {
	const user = gatewayUser();
	const waiter = vi.fn();
	Object.assign(user, {
		memberLookupDrops: new Map(),
		waitingmembers: new Map([["g1", new Map([["u1", waiter]])]]),
	});

	user.giveUpMemberLookups("g1");

	expect(waiter).toHaveBeenCalledWith(undefined);
	expect(user.waitingmembers.has("g1")).toBe(false);
});

it("an unanswered op-8 member lookup times out, settles its waiters as failed, and unblocks later lookups", async () => {
	const user = gatewayUser();
	const waiter1 = vi.fn();
	Object.assign(user, {
		session_id: "sess-1",
		resume_gateway_url: "wss://resume.test",
		lastSequence: 41,
		fetchingmembers: new Map(),
		memberLookupDrops: new Map(),
		noncemap: new Map(),
		noncebuild: new Map(),
		searchMap: new Map(),
		waitingmembers: new Map([["g1", new Map([["u1", waiter1]])]]),
		loaduser: () => {},
	});
	user.initwebsocket(true);
	const ws = FakeWebSocket.sockets[0];
	await resumeOn(ws);
	user.getmembers();
	await vi.advanceTimersByTimeAsync(20);

	const firstOp8 = ws.sent.find((m) => m.op === 8) as {d: {nonce: string; user_ids: string[]}};
	expect(firstOp8).toBeDefined();
	expect(user.fetchingmembers.has("g1")).toBe(true);

	// Server ignores op 8 (e.g. no-access): timeout must settle waiters and release the guild.
	await vi.advanceTimersByTimeAsync(MEMBER_LOOKUP_TIMEOUT_MS);

	expect(waiter1).toHaveBeenCalledTimes(1);
	expect(waiter1).toHaveBeenCalledWith(undefined);
	expect(user.memberLookupFailed("u1", "g1")).toBe(true);
	expect(user.fetchingmembers.has("g1")).toBe(false);
	expect(user.noncemap.size).toBe(0);
	expect(user.noncebuild.size).toBe(0);
	expect(user.waitingmembers.has("g1")).toBe(false);

	// A late chunk for the timed-out nonce is ignored.
	await user.gotChunk({
		chunk_index: 0,
		chunk_count: 1,
		nonce: firstOp8.d.nonce,
		members: [{id: "u1", roles: []} as never],
		presences: [],
	});
	expect(waiter1).toHaveBeenCalledTimes(1);

	// A subsequent lookup in the same guild is not wedged behind the timed-out request.
	const waiter2 = vi.fn();
	user.waitingmembers.set("g1", new Map([["u2", waiter2]]));
	user.getmembers();
	await vi.advanceTimersByTimeAsync(20);

	const op8s = ws.sent.filter((m) => m.op === 8) as {d: {nonce: string; user_ids: string[]}}[];
	expect(op8s).toHaveLength(2);
	expect(op8s[1].d.user_ids).toEqual(["u2"]);
	const member2 = {id: "u2", roles: []};
	await user.gotChunk({
		chunk_index: 0,
		chunk_count: 1,
		nonce: op8s[1].d.nonce,
		members: [member2 as never],
		presences: [],
	});
	await vi.advanceTimersByTimeAsync(0);
	expect(waiter2).toHaveBeenCalledWith(member2);
	expect(user.memberLookupFailed("u2", "g1")).toBe(false);
});

it("a partial multi-chunk op-8 that stalls delivers arrived entries and marks only missing ids failed", async () => {
	const user = gatewayUser();
	const w1 = vi.fn();
	const w2 = vi.fn();
	const w3 = vi.fn();
	Object.assign(user, {
		session_id: "sess-1",
		resume_gateway_url: "wss://resume.test",
		lastSequence: 41,
		fetchingmembers: new Map(),
		memberLookupDrops: new Map(),
		noncemap: new Map(),
		noncebuild: new Map(),
		searchMap: new Map(),
		waitingmembers: new Map([
			[
				"g1",
				new Map([
					["u1", w1],
					["u2", w2],
					["u3", w3],
				]),
			],
		]),
		loaduser: () => {},
	});
	user.initwebsocket(true);
	const ws = FakeWebSocket.sockets[0];
	await resumeOn(ws);
	user.getmembers();
	await vi.advanceTimersByTimeAsync(20);

	const op8 = ws.sent.find((m) => m.op === 8) as {d: {nonce: string}};
	const member1 = {id: "u1", roles: []};
	await user.gotChunk({
		chunk_index: 0,
		chunk_count: 2,
		nonce: op8.d.nonce,
		members: [member1 as never],
		not_found: ["u2"],
		presences: [],
	});

	// Chunk 1 never arrives; timeout settles partial results and fails only u3.
	await vi.advanceTimersByTimeAsync(MEMBER_LOOKUP_TIMEOUT_MS);

	expect(w1).toHaveBeenCalledWith(member1);
	expect(user.memberLookupFailed("u1", "g1")).toBe(false);
	expect(w2).toHaveBeenCalledWith(undefined);
	expect(user.memberLookupFailed("u2", "g1")).toBe(false);
	expect(w3).toHaveBeenCalledWith(undefined);
	expect(user.memberLookupFailed("u3", "g1")).toBe(true);
	expect(user.fetchingmembers.has("g1")).toBe(false);
});

it("a complete chunk omitting an asked id settles it once instead of re-asking in a loop", async () => {
	const user = gatewayUser();
	const waiter = vi.fn();
	Object.assign(user, {
		session_id: "sess-1",
		resume_gateway_url: "wss://resume.test",
		lastSequence: 41,
		fetchingmembers: new Map(),
		memberLookupDrops: new Map(),
		noncemap: new Map(),
		noncebuild: new Map(),
		searchMap: new Map(),
		waitingmembers: new Map([["g1", new Map([["u1", waiter]])]]),
		loaduser: () => {},
	});
	user.initwebsocket(true);
	const ws = FakeWebSocket.sockets[0];
	await resumeOn(ws);
	user.getmembers();
	await vi.advanceTimersByTimeAsync(20);

	const op8 = ws.sent.find((m) => m.op === 8) as {d: {nonce: string}};
	await user.gotChunk({
		chunk_index: 0,
		chunk_count: 1,
		nonce: op8.d.nonce,
		members: [],
		not_found: [],
		presences: [],
	});
	await vi.advanceTimersByTimeAsync(50);

	expect(waiter).toHaveBeenCalledTimes(1);
	expect(waiter).toHaveBeenCalledWith(undefined);
	expect(user.memberLookupFailed("u1", "g1")).toBe(true);
	expect(ws.sent.filter((m) => m.op === 8)).toHaveLength(1);
});

it("multi-chunk not_found accumulates across chunks rather than overwriting earlier chunks", async () => {
	const user = gatewayUser();
	const w1 = vi.fn();
	const w2 = vi.fn();
	Object.assign(user, {
		session_id: "sess-1",
		resume_gateway_url: "wss://resume.test",
		lastSequence: 41,
		fetchingmembers: new Map(),
		memberLookupDrops: new Map(),
		noncemap: new Map(),
		noncebuild: new Map(),
		searchMap: new Map(),
		waitingmembers: new Map([
			[
				"g1",
				new Map([
					["u1", w1],
					["u2", w2],
				]),
			],
		]),
		loaduser: () => {},
	});
	user.initwebsocket(true);
	const ws = FakeWebSocket.sockets[0];
	await resumeOn(ws);
	user.getmembers();
	await vi.advanceTimersByTimeAsync(20);

	const op8 = ws.sent.find((m) => m.op === 8) as {d: {nonce: string}};
	await user.gotChunk({
		chunk_index: 0,
		chunk_count: 2,
		nonce: op8.d.nonce,
		members: [],
		not_found: ["u1"],
		presences: [],
	});
	await user.gotChunk({
		chunk_index: 1,
		chunk_count: 2,
		nonce: op8.d.nonce,
		members: [],
		not_found: ["u2"],
		presences: [],
	});
	await vi.advanceTimersByTimeAsync(0);

	expect(w1).toHaveBeenCalledWith(undefined);
	expect(w2).toHaveBeenCalledWith(undefined);
	expect(user.memberLookupFailed("u1", "g1")).toBe(false);
	expect(user.memberLookupFailed("u2", "g1")).toBe(false);
});

it("giveUpMemberLookups during an in-flight op-8 does not double-resolve waiters when the timer expires", async () => {
	const user = gatewayUser();
	const waiter = vi.fn();
	Object.assign(user, {
		session_id: "sess-1",
		resume_gateway_url: "wss://resume.test",
		lastSequence: 41,
		fetchingmembers: new Map(),
		memberLookupDrops: new Map(),
		noncemap: new Map(),
		noncebuild: new Map(),
		waitingmembers: new Map([["g1", new Map([["u1", waiter]])]]),
		loaduser: () => {},
	});
	user.initwebsocket(true);
	const ws = FakeWebSocket.sockets[0];
	await resumeOn(ws);
	user.getmembers();
	await vi.advanceTimersByTimeAsync(20);

	user.giveUpMemberLookups("g1");
	await vi.advanceTimersByTimeAsync(MEMBER_LOOKUP_TIMEOUT_MS);

	expect(waiter).toHaveBeenCalledTimes(1);
});

it("abandonMemberRequests settles pending searchMap queries instead of leaving them hung", () => {
	const user = gatewayUser();
	const searchCb = vi.fn();
	Object.assign(user, {
		fetchingmembers: new Map(),
		memberLookupDrops: new Map(),
		noncemap: new Map(),
		noncebuild: new Map(),
		searchMap: new Map([["s1", searchCb]]),
		waitingmembers: new Map(),
	});

	user.abandonMemberRequests();

	expect(user.searchMap.size).toBe(0);
	expect(searchCb).toHaveBeenCalledTimes(1);
	expect(searchCb).toHaveBeenCalledWith(expect.objectContaining({members: [], presences: []}));
});

it("a duplicate chunk_index does not complete a multi-chunk op-8 before the missing chunk arrives", async () => {
	const user = gatewayUser();
	const w1 = vi.fn();
	const w2 = vi.fn();
	Object.assign(user, {
		session_id: "sess-1",
		resume_gateway_url: "wss://resume.test",
		lastSequence: 41,
		fetchingmembers: new Map(),
		memberLookupDrops: new Map(),
		noncemap: new Map(),
		noncebuild: new Map(),
		searchMap: new Map(),
		waitingmembers: new Map([
			[
				"g1",
				new Map([
					["u1", w1],
					["u2", w2],
				]),
			],
		]),
		loaduser: () => {},
	});
	user.initwebsocket(true);
	const ws = FakeWebSocket.sockets[0];
	await resumeOn(ws);
	user.getmembers();
	await vi.advanceTimersByTimeAsync(20);

	const op8 = ws.sent.find((m) => m.op === 8) as {d: {nonce: string}};
	const member1 = {id: "u1", roles: []};
	const member2 = {id: "u2", roles: []};
	await user.gotChunk({
		chunk_index: 0,
		chunk_count: 2,
		nonce: op8.d.nonce,
		members: [member1 as never],
		presences: [],
	});
	// Duplicate chunk 0 must not prematurely satisfy chunk_count === 2.
	await user.gotChunk({
		chunk_index: 0,
		chunk_count: 2,
		nonce: op8.d.nonce,
		members: [member1 as never],
		presences: [],
	});
	await vi.advanceTimersByTimeAsync(0);
	expect(w1).not.toHaveBeenCalled();
	expect(w2).not.toHaveBeenCalled();

	await user.gotChunk({
		chunk_index: 1,
		chunk_count: 2,
		nonce: op8.d.nonce,
		members: [member2 as never],
		presences: [],
	});
	await vi.advanceTimersByTimeAsync(0);
	expect(w1).toHaveBeenCalledWith(member1);
	expect(w2).toHaveBeenCalledWith(member2);
});

it("a synchronous ws.send failure in getmembers cleans up nonce state without wedging the guild", async () => {
	const user = gatewayUser();
	const waiter = vi.fn();
	const send = vi.fn(() => {
		throw new Error("socket closing");
	});
	Object.assign(user, {
		fetchingmembers: new Map(),
		memberLookupDrops: new Map(),
		noncemap: new Map(),
		noncebuild: new Map(),
		searchMap: new Map(),
		waitingmembers: new Map([["g1", new Map([["u1", waiter]])]]),
		ws: {
			readyState: WebSocket.OPEN,
			send,
		},
	});

	user.getmembers();
	await vi.advanceTimersByTimeAsync(100);

	expect(send).toHaveBeenCalledTimes(1);
	expect(user.noncemap.size).toBe(0);
	expect(user.noncebuild.size).toBe(0);
	expect(user.fetchingmembers.has("g1")).toBe(false);
	expect(waiter).not.toHaveBeenCalled();
	expect(user.waitingmembers.get("g1")?.has("u1")).toBe(true);
});
