import {afterEach, beforeEach, expect, it, vi} from "vitest";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first) — same bootstrap as the other suites.
const {Localuser} = await import("./localuser");
const {VoiceFactory} = await import("./voice");
const {FakeWebSocket} = await import("./test/gateway");

/** Every AudioContext the app opened during the test. */
let opened: AudioContext[] = [];
const RealAudioContext = globalThis.AudioContext;
/** The test's own, for making real audio streams. */
const source = new RealAudioContext();

beforeEach(() => {
	opened = [];
	FakeWebSocket.sockets = [];
	vi.stubGlobal("WebSocket", FakeWebSocket);
	vi.stubGlobal(
		"AudioContext",
		class extends RealAudioContext {
			constructor() {
				super();
				opened.push(this);
			}
		},
	);
});
afterEach(async () => {
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
	// Suspended, not closed: closing one that is still starting rejects its start.
	await Promise.all(opened.filter((c) => c.state !== "closed").map((c) => c.suspend()));
});

/** A real audio stream, standing in for a microphone or a speaker. */
const audioStream = () => source.createMediaStreamDestination().stream;
const live = (stream: MediaStream) => stream.getTracks().some((t) => t.readyState === "live");

function inCall() {
	const factory = new VoiceFactory({id: "me"}, () => {}, false);
	const voice = factory.makeVoice("g", "A", {bitrate: 64000});
	factory.joinVoice("A", "g");
	return {factory, voice};
}

/** An account whose only audio input is "mic1", answered with `stream`. */
function accountPicking(stream: MediaStream, factory: InstanceType<typeof VoiceFactory>) {
	vi.spyOn(navigator.mediaDevices, "enumerateDevices").mockResolvedValue([
		{kind: "audioinput", deviceId: "mic1", label: "Mic", groupId: ""} as MediaDeviceInfo,
	]);
	vi.spyOn(navigator.mediaDevices, "getUserMedia").mockResolvedValue(stream);
	const perminfo: {localuser?: {defaultAudio?: string}} = {};
	const user = Object.assign(Object.create(Localuser.prototype), {
		voiceFactory: factory,
		userinfo: {localuserStore: perminfo},
	});
	return {user, perminfo};
}

it("a microphone granted after the call was left is stopped", async () => {
	const {voice} = inCall();
	await voice.leave();
	const mic = audioStream();

	await voice.giveMicTrack(mic);

	expect(live(mic)).toBe(false);
	expect(voice.micTrack).toBeUndefined();
});

it("a microphone granted during the call stays on until the call is left", async () => {
	const {voice} = inCall();
	const mic = audioStream();

	await voice.giveMicTrack(mic);
	expect(live(mic)).toBe(true);

	await voice.leave();
	expect(live(mic)).toBe(false);
});

it("choosing a microphone with no call saves it and leaves none running", async () => {
	const mic = audioStream();
	const {user, perminfo} = accountPicking(mic, new VoiceFactory({id: "me"}, () => {}, false));

	await user.setNewDefualtDevice("mic1");

	expect(perminfo.localuser?.defaultAudio).toBe("mic1");
	expect(live(mic)).toBe(false);
});

it("choosing a microphone after leaving a call leaves none running", async () => {
	const {factory, voice} = inCall();
	await voice.leave();
	const mic = audioStream();
	const {user, perminfo} = accountPicking(mic, factory);

	await user.setNewDefualtDevice("mic1");

	expect(perminfo.localuser?.defaultAudio).toBe("mic1");
	expect(live(mic)).toBe(false);
});

it("a system default microphone granted after the call ended is stopped", async () => {
	const {factory} = inCall();
	const mic = audioStream();
	const {user} = accountPicking(mic, factory);
	vi.spyOn(navigator.mediaDevices, "getUserMedia").mockImplementation(async () => {
		factory.teardown();
		return mic;
	});

	await user.useSystemDefaultMic();

	expect(live(mic)).toBe(false);
});

it("choosing the system default during a call gives the call that microphone", async () => {
	const {factory, voice} = inCall();
	const mic = audioStream();
	const {user, perminfo} = accountPicking(mic, factory);
	perminfo.localuser = {defaultAudio: "mic1"};

	await user.useSystemDefaultMic();

	expect(perminfo.localuser.defaultAudio).toBeUndefined();
	expect(voice.micTrack).toBe(mic.getAudioTracks()[0]);
	expect(live(mic)).toBe(true);
});

it("a camera granted after the call was left is stopped", async () => {
	const {voice} = inCall();
	await voice.leave();
	const canvas = document.createElement("canvas");
	canvas.getContext("2d");
	const camera = canvas.captureStream();
	expect(live(camera)).toBe(true);

	await voice.startVideo(camera);

	expect(live(camera)).toBe(false);
});

it("leaving suspends the microphone's audio context, and a rejoin resumes it", async () => {
	// The calls, not the state: a headless browser may never start an AudioContext.
	const {factory, voice} = inCall();
	const calls: string[] = [];
	vi.spyOn(voice.micContext, "resume").mockImplementation(async () => void calls.push("resume"));
	vi.spyOn(voice.micContext, "suspend").mockImplementation(async () => void calls.push("suspend"));
	await voice.giveMicTrack(audioStream());

	await voice.leave();
	expect(calls).toEqual(["resume", "suspend"]);

	factory.joinVoice("A", "g");
	await voice.giveMicTrack(audioStream());
	expect(calls).toEqual(["resume", "suspend", "resume"]);
});

it("a new microphone disconnects the old one", async () => {
	const {voice} = inCall();
	const made = vi.spyOn(voice.micContext, "createMediaStreamSource");
	await voice.giveMicTrack(audioStream());
	const old = vi.spyOn(made.mock.results[0].value as MediaStreamAudioSourceNode, "disconnect");

	await voice.giveMicTrack(audioStream());

	expect(old).toHaveBeenCalled();
});

it("leaving closes every speaker's audio context, and a replaced speaker's closes at once", async () => {
	const {voice} = inCall();
	await voice.startWebRTC();
	const speaks = (id: string) => {
		const media = audioStream();
		Object.defineProperty(media, "id", {value: id + "-audio"});
		voice.pc!.ontrack!({
			streams: [media],
			track: media.getAudioTracks()[0],
			receiver: {},
		} as unknown as RTCTrackEvent);
		return opened.at(-1)!;
	};
	const first = speaks("u1");
	const second = speaks("u1");
	const other = speaks("u2");

	await vi.waitFor(() => expect(first.state).toBe("closed"));
	expect([second.state, other.state]).not.toContain("closed");

	await voice.leave();
	await vi.waitFor(() => expect([second.state, other.state]).toEqual(["closed", "closed"]));
	expect(voice.uVolMap.size).toBe(0);
});
