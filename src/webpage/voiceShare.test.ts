import {afterEach, beforeEach, expect, it, vi} from "vitest";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first) — same bootstrap as the other suites.
await import("./localuser");
const {VoiceFactory} = await import("./voice");
const {FakeWebSocket} = await import("./test/gateway");

beforeEach(() => {
	FakeWebSocket.sockets = [];
	vi.stubGlobal("WebSocket", FakeWebSocket);
});
afterEach(() => vi.unstubAllGlobals());

/** A screen capture as getDisplayMedia hands it over: a video track and, often, an audio one. */
function capture() {
	const track = (kind: string) => Object.assign(new EventTarget(), {kind, stop: vi.fn()});
	const tracks = [track("video"), track("audio")];
	const stream = {
		getTracks: () => tracks,
		getVideoTracks: () => tracks.filter((t) => t.kind === "video"),
		getAudioTracks: () => tracks.filter((t) => t.kind === "audio"),
	} as unknown as MediaStream;
	return {stream, tracks};
}

/** A factory in a call on channel A of guild g, sharing its screen; gateway sends recorded. */
function sharing() {
	const sent: {op: number}[] = [];
	const factory = new VoiceFactory({id: "me"}, (obj) => void sent.push(obj as {op: number}), false);
	const voice = factory.makeVoice("g", "A", {bitrate: 64000});
	factory.joinVoice("A", "g");
	voice.open = true;
	const {stream, tracks} = capture();
	// The stream's own connection never comes up here: the share is still connecting.
	void factory.createLive(stream);
	sent.length = 0;
	return {factory, voice, sent, tracks};
}

it("ending the account's session stops every track of the screen capture", () => {
	const {factory, tracks} = sharing();

	factory.teardown();

	for (const t of tracks) expect(t.stop).toHaveBeenCalled();
	expect(factory.liveStream).toBeUndefined();
	expect(factory.islive).toBe(false);
});

it("leaving the call stops every track of the screen capture", async () => {
	const {factory, voice, tracks} = sharing();

	await voice.leave();

	for (const t of tracks) expect(t.stop).toHaveBeenCalled();
	expect(factory.liveStream).toBeUndefined();
});

it("leaving the call also leaves a stream that is still connecting", async () => {
	const {voice} = sharing();
	const pending = {leave: vi.fn()};
	// Joined, but no video yet: it is in voiceMap, not yet in liveMap.
	voice.voiceMap.set("other", pending as never);

	await voice.leave();

	expect(pending.leave).toHaveBeenCalled();
	expect(voice.voiceMap.size).toBe(0);
});

it("the browser ending the share while it still connects ends it here too", () => {
	const {factory, sent, tracks} = sharing();

	tracks[0].dispatchEvent(new Event("ended"));

	expect(sent.filter((m) => m.op === 19)).toHaveLength(1);
	expect(tracks[1].stop).toHaveBeenCalled();
	expect(factory.liveStream).toBeUndefined();
});

it("stopping the share stops every track of the screen capture", () => {
	const {factory, voice, sent, tracks} = sharing();

	voice.stopStream();

	expect(sent.filter((m) => m.op === 19)).toHaveLength(1);
	for (const t of tracks) expect(t.stop).toHaveBeenCalled();
	expect(factory.liveStream).toBeUndefined();
});

it("ending the session tells no gateway about the share", () => {
	const {factory, sent} = sharing();

	factory.teardown();

	expect(sent.filter((m) => m.op === 19)).toEqual([]);
});

it("moving to another call ends the share", () => {
	const {factory, tracks} = sharing();
	factory.makeVoice("g", "B", {bitrate: 64000});

	factory.joinVoice("B", "g");

	for (const t of tracks) expect(t.stop).toHaveBeenCalled();
});

it("leaving someone else's stream keeps your own share running", async () => {
	const {factory, voice, tracks} = sharing();
	const {Voice} = await import("./voice");
	const watching = new Voice(
		"me",
		{bitrate: 10000, stream: true},
		{url: "wss://v.test", token: "t"},
		factory,
	);
	watching.open = true;
	voice.voiceMap.set("other", watching);

	voice.leaveLive("other");

	for (const t of tracks) expect(t.stop).not.toHaveBeenCalled();
	expect(factory.liveStream).toBeDefined();
});

it("the share's own stream connection dropping ends the share, once", async () => {
	const {factory, voice, sent, tracks} = sharing();
	const {Voice} = await import("./voice");
	const own = new Voice(
		"me",
		{bitrate: 10000, stream: true},
		{url: "wss://v.test", token: "t"},
		factory,
	);
	own.open = true;
	own.cammera = {stop: vi.fn()} as never;
	voice.voiceMap.set("me", own);

	await own.leave();

	expect(sent.filter((m) => m.op === 19)).toHaveLength(1);
	for (const t of tracks) expect(t.stop).toHaveBeenCalled();
	expect(voice.isLive()).toBe(false);
});

it("the browser ending one track sends one stop, and an old capture's tracks none", () => {
	const {factory, sent, tracks} = sharing();
	const next = capture();
	void factory.createLive(next.stream);
	sent.length = 0;

	// The old capture was replaced (and stopped): its late "ended" is not this share's.
	tracks[0].dispatchEvent(new Event("ended"));
	expect(sent.filter((m) => m.op === 19)).toEqual([]);
	for (const t of tracks) expect(t.stop).toHaveBeenCalled();

	next.tracks[0].dispatchEvent(new Event("ended"));
	next.tracks[1].dispatchEvent(new Event("ended"));
	expect(sent.filter((m) => m.op === 19)).toHaveLength(1);
});

it("a capture picked after the call ended is stopped at once, and nothing is sent", () => {
	const {factory, voice, sent} = sharing();
	factory.teardown();
	sent.length = 0;
	const late = capture();

	// Not awaited: the stop must not wait for a stream connection that will never come.
	void voice.createLive(late.stream);

	for (const t of late.tracks) expect(t.stop).toHaveBeenCalled();
	expect(sent).toEqual([]);
	expect(factory.liveStream).toBeUndefined();
});

/** The share's own stream connection, as streamCreate makes it once the share comes up. */
async function withOwnStream(voice: InstanceType<typeof VoiceFactory>["currentVoice"] & object) {
	const {Voice} = await import("./voice");
	const own = new Voice(
		"me",
		{bitrate: 10000, stream: true},
		{url: "wss://v.test", token: "t"},
		voice.owner,
	);
	own.open = true;
	own.cammera = {stop: vi.fn()} as never;
	voice.voiceMap.set("me", own);
	const left = vi.fn();
	voice.onLeaveStream = left;
	return {own, left};
}

it("the stop button ends a share that is up, with one stop sent", async () => {
	const {voice, sent, tracks} = sharing();
	const {left} = await withOwnStream(voice);

	voice.stopStream();

	expect(sent.filter((m) => m.op === 19)).toHaveLength(1);
	expect(left).toHaveBeenCalledTimes(1);
	for (const t of tracks) expect(t.stop).toHaveBeenCalled();
	expect(voice.isLive()).toBe(false);
});

it("the browser ending a share that is up sends one stop", async () => {
	const {voice, sent, tracks} = sharing();
	const {left} = await withOwnStream(voice);

	tracks[0].dispatchEvent(new Event("ended"));

	expect(sent.filter((m) => m.op === 19)).toHaveLength(1);
	expect(left).toHaveBeenCalledTimes(1);
	expect(voice.isLive()).toBe(false);
});

it("a second share replaces the first, which ends for the gateway too", async () => {
	const {factory, voice, sent, tracks} = sharing();
	await withOwnStream(voice);

	void factory.createLive(capture().stream);

	expect(sent.filter((m) => m.op === 19)).toHaveLength(1);
	for (const t of tracks) expect(t.stop).toHaveBeenCalled();
	expect(voice.voiceMap.has("me")).toBe(false);
});
