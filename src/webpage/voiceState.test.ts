import {afterEach, beforeEach, expect, it, vi} from "vitest";
import type {voiceStatus} from "./jsontypes.js";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first) — same bootstrap as the other suites.
await import("./localuser");
const {Voice, VoiceFactory} = await import("./voice");
const {FakeWebSocket} = await import("./test/gateway");

beforeEach(() => {
	FakeWebSocket.sockets = [];
	vi.stubGlobal("WebSocket", FakeWebSocket);
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

function setup() {
	const factory = new VoiceFactory({id: "me"}, () => {}, false);
	const voice = factory.makeVoice("g", "A", {bitrate: 64000});
	return {factory, voice};
}

const state = (user_id: string, channel_id: string | null) =>
	({guild_id: "g", channel_id, user_id, session_id: "s"}) as unknown as voiceStatus;

const packet = (voice: InstanceType<typeof Voice>, json: unknown) =>
	voice.packet(new MessageEvent("message", {data: JSON.stringify(json)}));

it("a user leaving frees their own audio slot, not one named after their speaking flag", () => {
	const {voice} = setup();
	voice.users.set(5555, "u2");
	voice.speakingMap.set("u2", 1);
	const ourSender = {} as RTCRtpSender;
	voice.ssrcMap.set(ourSender, 1);

	voice.disconnect("u2");

	expect(voice.users.get(5555)).toBe("");
	expect(voice.users.has(1)).toBe(false);
	expect(voice.ssrcMap.get(ourSender)).toBe(1);
});

it("a heartbeat scheduled before a leave doesn't fire on the next call's socket", async () => {
	vi.useFakeTimers();
	const {voice} = setup();
	voice.open = true;
	voice.ws = new FakeWebSocket("ws://old") as unknown as WebSocket;
	await packet(voice, {op: 8, d: {heartbeat_interval: 30000}});

	await voice.leave();
	const fresh = new FakeWebSocket("ws://new");
	fresh.readyState = FakeWebSocket.OPEN;
	const send = vi.spyOn(fresh, "send");
	voice.ws = fresh as unknown as WebSocket;
	vi.advanceTimersByTime(1500);

	expect(send).not.toHaveBeenCalled();
});

it.each([1, -5, 2 ** 31, undefined])(
	"a voice heartbeat interval of %s stays bounded between beats",
	async (heartbeat_interval) => {
		vi.useFakeTimers();
		const {voice} = setup();
		voice.open = true;
		const ws = new FakeWebSocket("ws://v");
		ws.readyState = FakeWebSocket.OPEN;
		voice.ws = ws as unknown as WebSocket;
		await packet(voice, {op: 8, d: {heartbeat_interval}});
		await vi.advanceTimersByTimeAsync(1000);
		expect(ws.sent.filter((m) => m.op === 3)).toHaveLength(1);

		await packet(voice, {op: 6, d: {t: 1}});
		await vi.advanceTimersByTimeAsync(1000);
		expect(ws.sent.filter((m) => m.op === 3)).toHaveLength(1);
		await voice.leave();
	},
);

it("an op 8 with no payload falls back to the default interval instead of throwing", async () => {
	vi.useFakeTimers();
	const {voice} = setup();
	await expect(packet(voice, {op: 8})).resolves.toBeUndefined();
	expect(voice.timeout).toBe(30000);
});

it("setting the mic up again doesn't start a second speaking check", async () => {
	vi.useFakeTimers();
	const {voice} = setup();
	voice.ws = new FakeWebSocket("ws://v") as unknown as WebSocket;

	await voice.setupMic();
	await voice.setupMic();

	expect(vi.getTimerCount()).toBe(1);
});

it("a video waiting for its camera stops waiting once the call is left", async () => {
	vi.useFakeTimers();
	const {voice} = setup();
	voice.open = true;
	const started = voice.startVideo(new MediaStream());

	await voice.leave();
	await vi.advanceTimersByTimeAsync(500);

	expect(vi.getTimerCount()).toBe(0);
	await started;
});

it("joining a channel with no voice leaves the current call and state alone", () => {
	const {factory} = setup();
	factory.joinVoice("A", "g");
	const current = factory.currentVoice!;
	const leave = vi.spyOn(current, "leave");

	expect(() => factory.joinVoice("nope", "g")).toThrow();
	expect(leave).not.toHaveBeenCalled();
	expect(factory.curChan).toBe("A");
});

it("a repeated 'left voice' for someone fires one leave", () => {
	const {factory} = setup();
	const left = vi.fn();
	factory.onLeave = left;
	factory.voiceStateUpdate(state("u2", "A"));

	factory.voiceStateUpdate(state("u2", null));
	factory.voiceStateUpdate(state("u2", null));

	expect(left).toHaveBeenCalledTimes(1);
});

it("an SDP attribute keeps everything after its first '='", () => {
	const sdp = Voice.parsesdp(
		"v=0\nm=audio 9 UDP/TLS/RTP/SAVPF 111\na=fmtp:111 minptime=10;useinbandfec=1",
	);

	expect([...sdp.medias[0].atr.get("fmtp")!]).toEqual(["111 minptime=10;useinbandfec=1"]);
});

it("with no camera, our own video entry is dropped by its SSRC", async () => {
	const {voice} = setup();
	voice.vidusers.set(7777, "me");
	voice.vidusers.set(8888, "u2");
	vi.spyOn(voice, "getCamInfo").mockResolvedValue({} as never);

	// No connection yet, so it stops right after the video bookkeeping.
	await voice.cleanServerSDP("").catch(() => {});

	expect([...voice.vidusers]).toEqual([[8888, "u2"]]);
});

it("cleanServerSDP strips every carriage return from the last BUNDLE token", async () => {
	const {voice} = setup();
	voice.urlobj.url = "voice.test";
	voice.offer = "offer";
	vi.spyOn(voice, "getCamInfo").mockResolvedValue({video_ssrc: 0, rtx_ssrc: 0});
	voice.pc = {
		localDescription: {sdp: "v=0\r\na=group:BUNDLE 0 1\r\r\n"},
	} as unknown as RTCPeerConnection;
	const serverSdp = [
		"v=0",
		"m=audio 50044 UDP/TLS/RTP/SAVPF 111",
		"c=IN IP4 10.0.0.1",
		"a=rtcp:50044 IN IP4 10.0.0.1",
		"a=ice-ufrag:abcd",
		"a=ice-pwd:fixturepwdnotasecret00",
		"a=fingerprint:sha-256 AA",
		"a=candidate:1 1 udp 1 10.0.0.1 50044 typ host",
	].join("\r\n");

	const out = await voice.cleanServerSDP(serverSdp);
	const bundleLine = out.split("\n").find((line) => line.startsWith("a=group:BUNDLE"));

	expect(bundleLine).toBe("a=group:BUNDLE 0 1\r");
});

it("a late op 6 on a closed socket after leave doesn't re-arm the heartbeat", async () => {
	vi.useFakeTimers();
	const {factory, voice} = setup();
	voice.urlobj.url = "voice.test";
	factory.joinVoice("A", "g");
	void voice.startWS("s1", "g");
	const first = FakeWebSocket.sockets[0];

	await voice.leave();
	first.emit("message", {data: JSON.stringify({op: 6, d: {t: 1}})});

	expect(vi.getTimerCount()).toBe(0);
});

it("a late op 6 on an old socket after rejoin doesn't send a heartbeat on the new socket", async () => {
	vi.useFakeTimers();
	const {factory, voice} = setup();
	voice.urlobj.url = "voice.test";
	factory.joinVoice("A", "g");
	void voice.startWS("s1", "g");
	const first = FakeWebSocket.sockets[0];

	await voice.leave();
	factory.joinVoice("A", "g");
	void voice.startWS("s2", "g");
	const second = FakeWebSocket.sockets[1];
	second.readyState = FakeWebSocket.OPEN;
	const send = vi.spyOn(second, "send");

	first.emit("message", {data: JSON.stringify({op: 6, d: {t: 1}})});
	vi.advanceTimersByTime(voice.timeout + 1000);

	expect(send).not.toHaveBeenCalled();
});

it("an old socket opening after a leave and rejoin doesn't send op 0 or overwrite status", async () => {
	const {factory, voice} = setup();
	voice.urlobj.url = "voice.test";
	factory.joinVoice("A", "g");
	const firstStart = voice.startWS("s1", "g");
	const first = FakeWebSocket.sockets[0];

	await voice.leave();
	factory.joinVoice("A", "g");
	void voice.startWS("s2", "g");
	const second = FakeWebSocket.sockets[1];

	first.closed = undefined;
	first.emit("open", {});
	await firstStart;

	expect(first.closed).toBeDefined();
	expect(first.sent).toEqual([]);
	expect(voice.ws).toBe(second);
	expect(voice.open).toBe(true);
	expect(voice.status).toBe("wsOpen");
});

it("a signalingstatechange waiting for the server answer stops polling once the call is left", async () => {
	vi.useFakeTimers();
	const {voice} = setup();
	const pc = Object.assign(new EventTarget(), {
		signalingState: "have-local-offer",
		iceConnectionState: "new",
		connectionState: "new",
		close: vi.fn(),
	});
	voice.open = true;
	voice.pc = pc as unknown as RTCPeerConnection;
	voice.negotationneeded();

	pc.dispatchEvent(new Event("signalingstatechange"));
	await voice.leave();
	await vi.advanceTimersByTimeAsync(500);

	expect(vi.getTimerCount()).toBe(0);
});
