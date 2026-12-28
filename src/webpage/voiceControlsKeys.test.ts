import {afterEach, describe, expect, it, vi} from "vitest";
import {userEvent} from "vitest/browser";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
const {Localuser} = await import("./localuser");
const {Guild} = await import("./guild");
const {Channel} = await import("./channel");
const {Contextmenu} = await import("./contextmenu");
const {I18n} = await import("./i18n");
const {resetHeldKeyForTests} = await import("./utils/heldKey");

await I18n.done;

afterEach(() => {
	Contextmenu.declareMenu();
	resetHeldKeyForTests();
	vi.restoreAllMocks();
	document.body.replaceChildren();
});

function makeVoiceHarness(opts?: {
	mute?: boolean;
	open?: boolean;
	video?: boolean;
	live?: boolean;
	screenShare?: boolean;
	mics?: {deviceId: string; label: string}[];
}) {
	document.body.innerHTML = `
		<div id="voiceArea"></div>
		<div id="chatArea" style="display: none"></div>
		<div id="VoiceStatus"></div>
		<span id="VoiceGuild"></span>
		<div id="VoiceButtons"></div>
	`;

	let videoOn = opts?.video ?? false;
	let liveOn = opts?.live ?? false;
	let callOpen = opts?.open ?? false;
	const mics = opts?.mics ?? [
		{deviceId: "default", label: "System default"},
		{deviceId: "usb-mic", label: "USB Microphone"},
	];
	let defaultAudio = mics[0]?.deviceId ?? "default";

	const setNewDefualtDevice = vi.fn(async (id: string) => {
		defaultAudio = id;
	});
	const getAudioDeviceList = vi.fn(async () => mics);
	const showChannel = vi.fn(async () => {});

	const user = Object.assign(Object.create(Localuser.prototype), {
		user: {id: "me"},
		mute: opts?.mute ?? true,
		readysup: true,
		instanceConfig: {
			features: {
				voice_enabled: true,
				voice_screenShare_enabled: opts?.screenShare ?? true,
			},
		},
		voiceFactory: {
			get video() {
				return videoOn;
			},
			set mute(_v: boolean) {},
		},
		updateOtherMic: () => {},
		getAudioDeviceList,
		getDefaultAudio: () => defaultAudio,
		setNewDefualtDevice,
		regenVoiceIcons: vi.fn(),
		showChannel,
	}) as InstanceType<typeof Localuser>;

	const guild = Object.assign(Object.create(Guild.prototype), {
		id: "g1",
		properties: {name: "Test Server"},
		owner: user,
	}) as InstanceType<typeof Guild>;

	const voice = {
		get open() {
			return callOpen;
		},
		userids: new Map<string, {deaf: boolean; muted: boolean; video: boolean; live: boolean}>(),
		users: new Map<string, string>(),
		videos: new Map(),
		isLive: () => liveOn,
		getLive: () => undefined,
		leave: vi.fn(() => {
			callOpen = false;
			voice.userids.delete("me");
			voice.onLeave?.();
		}),
		startVideo: vi.fn(() => {
			videoOn = true;
		}),
		stopVideo: vi.fn(() => {
			videoOn = false;
		}),
		createLive: vi.fn(async () => {
			liveOn = true;
		}),
		stopStream: vi.fn(() => {
			liveOn = false;
		}),
		onVideo: undefined as ((vid: unknown, id: string) => void) | undefined,
		onGotStream: undefined as ((vid: unknown, id: string) => void) | undefined,
		onconnect: undefined as (() => void) | undefined,
		onLeaveStream: undefined as ((id: string) => void) | undefined,
		onLeave: undefined as (() => void) | undefined,
	};

	user.joinVoice = vi.fn(async () => {
		callOpen = true;
		voice.userids.set("me", {deaf: false, muted: user.mute, video: videoOn, live: liveOn});
		return undefined;
	});

	const openMessages = vi.fn(async () => {});
	const chatShown = vi.fn();
	const ch = Object.assign(Object.create(Channel.prototype), {
		id: "vc1",
		name: "Lounge",
		type: 2,
		owner: guild,
		voiceMode: "VoiceOnly",
		liveMap: new Map(),
		boxMap: new Map(),
		voiceTray: new Map(),
		voice,
		nsfwGated: () => false,
		openMessages,
		chatShown,
		decorateLive: vi.fn(),
		boxVid: vi.fn(),
		purgeVid: vi.fn(),
	}) as InstanceType<typeof Channel>;

	return {
		user,
		guild,
		ch,
		voice,
		openMessages,
		chatShown,
		getAudioDeviceList,
		setNewDefualtDevice,
		showChannel,
		setVideo: (v: boolean) => {
			videoOn = v;
		},
		setLive: (v: boolean) => {
			liveOn = v;
		},
		setOpen: (v: boolean) => {
			callOpen = v;
		},
	};
}

describe("Channel.setUpVoiceArea keyboard accessibility", () => {
	it("renders all voice controls as unnested native buttons with names and state", async () => {
		const {user, ch, voice, openMessages, chatShown, setVideo, setLive, setOpen} = makeVoiceHarness(
			{mute: true, open: false},
		);
		await ch.setUpVoiceArea();

		const row = document.querySelector<HTMLElement>("#voiceArea .buttonRow")!;
		const buttons = [...row.querySelectorAll("button")];
		expect(buttons).toHaveLength(6);
		for (const btn of buttons) {
			expect(btn.type).toBe("button");
			expect(btn.getAttribute("aria-label")).toBeTruthy();
		}

		const mute = row.querySelector<HTMLButtonElement>("button.muteVoiceIcon")!;
		const muteOpt = row.querySelector<HTMLButtonElement>("button.muteOptDiv")!;
		expect(mute).not.toBeNull();
		expect(muteOpt).not.toBeNull();
		// Two buttons must not nest: mute and muteOpt are siblings inside .muteVoiceGroup.
		expect(mute.contains(muteOpt)).toBe(false);
		expect(mute.parentElement).toBe(muteOpt.parentElement);
		expect(mute.parentElement?.classList.contains("muteVoiceGroup")).toBe(true);

		expect(mute.getAttribute("aria-label")).toBe("Mute microphone");
		expect(mute.getAttribute("aria-pressed")).toBe("true");
		mute.focus();
		await userEvent.keyboard("{Enter}");
		expect(user.mute).toBe(false);
		expect(mute.getAttribute("aria-pressed")).toBe("false");
		// External mute toggle (e.g. dock mic button via updateMic) keeps voice-area mic synced.
		user.mute = true;
		user.updateMic();
		expect(mute.getAttribute("aria-pressed")).toBe("true");

		expect(muteOpt.getAttribute("aria-label")).toBe("Choose microphone");
		expect(muteOpt.getAttribute("aria-haspopup")).toBe("dialog");
		expect(muteOpt.getAttribute("aria-expanded")).toBe("false");

		const video = row.querySelector<HTMLButtonElement>('button[aria-label="Camera"]')!;
		const live = row.querySelector<HTMLButtonElement>('button[aria-label="Share screen"]')!;
		const call = row.querySelector<HTMLButtonElement>('button[aria-label="Join voice"]')!;
		const chat = row.querySelector<HTMLButtonElement>('button[aria-label="Channel chat"]')!;
		expect(video).not.toBeNull();
		expect(live).not.toBeNull();
		expect(call).not.toBeNull();
		expect(chat).not.toBeNull();

		expect(video.getAttribute("aria-pressed")).toBe("false");
		expect(live.getAttribute("aria-pressed")).toBe("false");
		expect(chat.getAttribute("aria-expanded")).toBe("false");
		expect(chat.getAttribute("aria-controls")).toBe("chatArea");

		// Keyboard activation on Join voice updates label to Leave voice.
		call.focus();
		await userEvent.keyboard(" ");
		await vi.waitFor(() => expect(call.getAttribute("aria-label")).toBe("Leave voice"));

		// onVideo / onGotStream / onLeaveStream / onLeave keep aria-pressed & aria-label in sync.
		setVideo(true);
		voice.onVideo?.(document.createElement("video"), "me");
		expect(video.getAttribute("aria-pressed")).toBe("true");

		setLive(true);
		voice.onGotStream?.(document.createElement("video"), "me");
		expect(live.getAttribute("aria-pressed")).toBe("true");

		setLive(false);
		voice.onLeaveStream?.("me");
		expect(live.getAttribute("aria-pressed")).toBe("false");

		setVideo(false);
		setOpen(false);
		voice.onLeave?.();
		expect(video.getAttribute("aria-pressed")).toBe("false");
		expect(call.getAttribute("aria-label")).toBe("Join voice");

		// onconnect refreshes Join voice -> Leave voice as well.
		setOpen(true);
		voice.onconnect?.();
		expect(call.getAttribute("aria-label")).toBe("Leave voice");

		// Keyboard activation on Channel chat toggles aria-expanded and calls chatShown after openMessages.
		chat.focus();
		await userEvent.keyboard("{Enter}");
		await vi.waitFor(() => expect(openMessages).toHaveBeenCalledTimes(1));
		expect(chat.getAttribute("aria-expanded")).toBe("true");
		expect(chatShown).toHaveBeenCalledTimes(1);

		await userEvent.keyboard("{Enter}");
		expect(chat.getAttribute("aria-expanded")).toBe("false");
	});

	it("opens the microphone-choice menu with enterMenu on keyboard activation and returns focus", async () => {
		const {ch, setNewDefualtDevice} = makeVoiceHarness();
		await ch.setUpVoiceArea();

		const muteOpt = document.querySelector<HTMLButtonElement>("#voiceArea button.muteOptDiv")!;
		muteOpt.focus();
		await userEvent.keyboard("{Enter}");

		await vi.waitFor(() => expect(document.querySelector(".contextmenu")).not.toBeNull());
		const menu = document.querySelector<HTMLElement>(".contextmenu")!;
		expect(menu.getAttribute("role")).toBe("dialog");
		expect(menu.getAttribute("aria-label")).toBe("Choose microphone");
		expect(muteOpt.getAttribute("aria-expanded")).toBe("true");
		expect(document.activeElement).toBe(menu);

		// Escape closes the menu, resets aria-expanded, and returns focus to muteOpt.
		await userEvent.keyboard("{Escape}");
		expect(menu.isConnected).toBe(false);
		expect(muteOpt.getAttribute("aria-expanded")).toBe("false");
		expect(document.activeElement).toBe(muteOpt);

		// Re-open by keyboard, tab to the second mic, press Enter to choose it, focus returns.
		await userEvent.keyboard(" ");
		await vi.waitFor(() => expect(document.querySelector(".contextmenu")).not.toBeNull());
		await userEvent.tab();
		await userEvent.tab();
		expect((document.activeElement as HTMLElement).textContent).toContain("USB Microphone");
		await userEvent.keyboard("{Enter}");

		expect(setNewDefualtDevice).toHaveBeenCalledWith("usb-mic");
		expect(muteOpt.getAttribute("aria-expanded")).toBe("false");
		expect(document.activeElement).toBe(muteOpt);
	});

	it("tracks aria-expanded on mouse click without moving focus via enterMenu, and drops stale async opens", async () => {
		const {ch, getAudioDeviceList} = makeVoiceHarness();
		let resolveFirst!: (list: {deviceId: string; label: string}[]) => void;
		getAudioDeviceList.mockImplementationOnce(() => new Promise((res) => (resolveFirst = res)));
		await ch.setUpVoiceArea();

		const muteOpt = document.querySelector<HTMLButtonElement>("#voiceArea button.muteOptDiv")!;
		// Start a slow open, then disconnect muteOpt before it resolves.
		muteOpt.dispatchEvent(new MouseEvent("click", {bubbles: true, cancelable: true, detail: 1}));
		muteOpt.remove();
		resolveFirst([{deviceId: "default", label: "System default"}]);
		await new Promise((r) => setTimeout(r, 0));
		expect(document.querySelector(".contextmenu")).toBeNull();

		// Fresh voice area: pointer click opens menu without stealing focus into menu.
		document.getElementById("voiceArea")!.replaceChildren();
		await ch.setUpVoiceArea();
		const freshOpt = document.querySelector<HTMLButtonElement>("#voiceArea button.muteOptDiv")!;
		freshOpt.dispatchEvent(new MouseEvent("click", {bubbles: true, cancelable: true, detail: 1}));
		await vi.waitFor(() => expect(document.querySelector(".contextmenu")).not.toBeNull());
		const menu = document.querySelector<HTMLElement>(".contextmenu")!;
		expect(freshOpt.getAttribute("aria-expanded")).toBe("true");
		expect(document.activeElement).not.toBe(menu);

		Contextmenu.declareMenu();
		expect(freshOpt.getAttribute("aria-expanded")).toBe("false");
	});

	it("ignores an earlier getAudioDeviceList resolution if a newer click already ran", async () => {
		const {ch, getAudioDeviceList} = makeVoiceHarness();
		let resolve1!: (list: {deviceId: string; label: string}[]) => void;
		let resolve2!: (list: {deviceId: string; label: string}[]) => void;
		getAudioDeviceList
			.mockImplementationOnce(() => new Promise((res) => (resolve1 = res)))
			.mockImplementationOnce(() => new Promise((res) => (resolve2 = res)));
		await ch.setUpVoiceArea();

		const muteOpt = document.querySelector<HTMLButtonElement>("#voiceArea button.muteOptDiv")!;
		muteOpt.focus();
		await userEvent.keyboard("{Enter}");
		await userEvent.keyboard("{Enter}");

		resolve2([{deviceId: "new-mic", label: "New Mic"}]);
		await vi.waitFor(() => expect(document.querySelector(".contextmenu")).not.toBeNull());
		const menu2 = document.querySelector<HTMLElement>(".contextmenu")!;
		expect(menu2.textContent).toContain("New Mic");

		resolve1([{deviceId: "old-mic", label: "Old Mic"}]);
		await new Promise((r) => setTimeout(r, 0));
		expect(document.querySelector(".contextmenu")).toBe(menu2);
		expect(menu2.textContent).not.toContain("Old Mic");
		expect(muteOpt.getAttribute("aria-expanded")).toBe("true");
	});
});

describe("Localuser.changeVCStatus keyboard accessibility", () => {
	it("renders VoiceButtons as native labeled buttons and makes VoiceGuild keyboard-activatable", async () => {
		const {user, ch, voice, showChannel, setVideo, setLive} = makeVoiceHarness({open: true});
		user.changeVCStatus("done", ch);

		const voiceGuild = document.getElementById("VoiceGuild")!;
		expect(voiceGuild.getAttribute("role")).toBe("button");
		expect(voiceGuild.tabIndex).toBe(0);
		voiceGuild.focus();
		await userEvent.keyboard("{Enter}");
		expect(showChannel).toHaveBeenCalledWith("vc1");

		const buttons = [...document.querySelectorAll<HTMLButtonElement>("#VoiceButtons button")];
		expect(buttons).toHaveLength(3);
		for (const btn of buttons) expect(btn.type).toBe("button");

		const leave = document.querySelector<HTMLButtonElement>(
			'#VoiceButtons button[aria-label="Leave voice"]',
		)!;
		const video = document.querySelector<HTMLButtonElement>(
			'#VoiceButtons button[aria-label="Camera"]',
		)!;
		const share = document.querySelector<HTMLButtonElement>(
			'#VoiceButtons button[aria-label="Share screen"]',
		)!;
		expect(leave).not.toBeNull();
		expect(video.getAttribute("aria-pressed")).toBe("false");
		expect(share.getAttribute("aria-pressed")).toBe("false");

		setVideo(true);
		setLive(true);
		user.regenVoiceIcons();
		expect(video.getAttribute("aria-pressed")).toBe("true");
		expect(share.getAttribute("aria-pressed")).toBe("true");

		leave.focus();
		await userEvent.keyboard("{Enter}");
		expect(voice.leave).toHaveBeenCalledTimes(1);

		// Clearing on "left" removes button role/tabindex/handler from #VoiceGuild.
		user.changeVCStatus("left", ch);
		expect(voiceGuild.hasAttribute("role")).toBe(false);
		expect(voiceGuild.hasAttribute("tabindex")).toBe(false);
		expect(document.querySelectorAll("#VoiceButtons button")).toHaveLength(0);
	});

	it("catches showChannel rejections from #VoiceGuild without unhandled rejections", async () => {
		const {user, ch, showChannel} = makeVoiceHarness({open: true});
		const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
		showChannel.mockRejectedValueOnce(new Error("boom"));
		user.changeVCStatus("done", ch);

		const voiceGuild = document.getElementById("VoiceGuild")!;
		voiceGuild.focus();
		await userEvent.keyboard("{Enter}");
		await vi.waitFor(() => expect(errSpy).toHaveBeenCalled());
	});
});

describe("voice control CSS target sizes and icon colours", () => {
	it("keeps 54px main buttons, >=24px mic-choice target, and red muted/hangup icon colours", async () => {
		// @ts-expect-error Vite's ?inline import returns the stylesheet text.
		const {default: style} = await import("./public/style.css?inline");
		// @ts-expect-error Vite's ?inline import returns the stylesheet text.
		const {default: themes} = await import("./themes.css?inline");
		const styleEl = document.createElement("style");
		styleEl.textContent = `${style}\n${themes}`;
		document.head.append(styleEl);
		document.body.className = "Dark-theme";
		try {
			const {user, ch} = makeVoiceHarness({mute: true, open: false});
			await ch.setUpVoiceArea();
			user.changeVCStatus("done", ch);

			const mute = document.querySelector<HTMLButtonElement>("#voiceArea button.muteVoiceIcon")!;
			const muteOpt = document.querySelector<HTMLButtonElement>("#voiceArea button.muteOptDiv")!;
			const call = document.querySelector<HTMLButtonElement>(
				'#voiceArea button[aria-label="Join voice"]',
			)!;
			const micIcon = mute.querySelector("span")!;
			const dockLeaveIcon = document.querySelector<HTMLElement>(
				'#VoiceButtons button[aria-label="Leave voice"] span',
			)!;
			const dockShareIcon = document.querySelector<HTMLElement>(
				'#VoiceButtons button[aria-label="Share screen"] span',
			)!;

			const resolveThemeColor = (cssVar: string) => {
				const probe = document.createElement("span");
				probe.style.color = `var(${cssVar})`;
				document.body.append(probe);
				const resolved = getComputedStyle(probe).color;
				probe.remove();
				return resolved;
			};
			const red = resolveThemeColor("--red");
			const primaryText = resolveThemeColor("--primary-text");

			expect(Math.round(mute.getBoundingClientRect().width)).toBe(54);
			expect(Math.round(mute.getBoundingClientRect().height)).toBe(54);
			expect(Math.round(call.getBoundingClientRect().width)).toBe(54);
			expect(Math.round(muteOpt.getBoundingClientRect().width)).toBeGreaterThanOrEqual(24);
			expect(Math.round(muteOpt.getBoundingClientRect().height)).toBeGreaterThanOrEqual(24);
			expect(Math.round(micIcon.getBoundingClientRect().width)).toBe(32);
			expect(Math.round(micIcon.getBoundingClientRect().height)).toBe(32);
			// .svg-micmute and .svg-hangup must keep var(--red).
			expect(getComputedStyle(micIcon).backgroundColor).toBe(red);
			expect(getComputedStyle(dockLeaveIcon).backgroundColor).toBe(red);
			// .svg-stream in #VoiceButtons uses var(--primary-text).
			expect(getComputedStyle(dockShareIcon).backgroundColor).toBe(primaryText);

			// Keyboard focus renders a visible focus outline on voice buttons (independent of tab order).
			for (let i = 0; i < 10 && document.activeElement !== mute; i++) {
				await userEvent.tab();
			}
			expect(document.activeElement).toBe(mute);
			const muteFocus = getComputedStyle(mute);
			expect(muteFocus.outlineStyle).not.toBe("none");
			expect(parseFloat(muteFocus.outlineWidth)).toBeGreaterThan(0);
		} finally {
			document.body.className = "";
			styleEl.remove();
		}
	});
});
