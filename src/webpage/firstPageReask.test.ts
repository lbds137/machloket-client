import {afterEach, expect, it, vi} from "vitest";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("./localuser");
const {Channel} = await import("./channel");
const {armRateLimit} = await import("./utils/rateLimitWindows");

const FPR_API = "http://fpr.test/api/v9";
/** The refused channel's history bucket (id 200), which the re-ask reads. */
const HISTORY = FPR_API + "/channels/200/messages";

afterEach(() => {
	vi.restoreAllMocks();
	vi.useRealTimers();
	document.getElementById("scrollWrap")?.remove();
	document.getElementById("loadingdiv")?.remove();
	for (const id of [
		"typebox",
		"typediv",
		"upload",
		"gifTB",
		"stickerTB",
		"emojiTB",
		"mobileSend",
		"chatArea",
		"voiceArea",
		"channelTopic",
		"pinnedMDiv",
		"realbox",
	]) {
		document.getElementById(id)?.remove();
	}
});

/** The focused channel's view with the skeleton up and the opening page refused. */
function refusedChannel() {
	for (const id of ["scrollWrap", "loadingdiv"]) {
		const el = document.createElement("div");
		el.id = id;
		document.body.append(el);
	}
	const localuser: {channelfocus?: unknown} = {};
	const channel = Object.assign(Object.create(Channel.prototype), {
		id: "200",
		owner: {localuser, info: {api: FPR_API}},
		messages: new Map(),
		idToPrev: new Map(),
		idToNext: new Map(),
		lastreadmessageid: undefined,
		firstPageRefused: true,
		infinite: {getDiv: async () => document.createElement("div"), delete: async () => {}},
		focus: async () => {},
	}) as InstanceType<typeof Channel>;
	Object.defineProperty(channel, "localuser", {
		value: localuser,
		writable: true,
		configurable: true,
	});
	localuser.channelfocus = channel;
	document.getElementById("loadingdiv")!.classList.add("loading");
	return channel;
}

/** Focused channel view with full DOM and stub scaffold needed by getHTML. */
function scaffoldedChannel() {
	const channel = refusedChannel();

	for (const id of [
		"typediv",
		"upload",
		"gifTB",
		"stickerTB",
		"emojiTB",
		"mobileSend",
		"chatArea",
		"voiceArea",
		"pinnedMDiv",
		"realbox",
	]) {
		const el = document.createElement("div");
		el.id = id;
		document.body.append(el);
	}

	const topic = document.createElement("span");
	topic.id = "channelTopic";
	document.body.append(topic);

	const typebox = document.createElement("div");
	typebox.id = "typebox";
	Object.assign(typebox, {
		markdown: {
			boxEnabled: true,
			boxupdate: () => {},
			txt: "",
			owner: undefined,
		},
	});
	document.body.append(typebox);

	const localuser = {
		channelfocus: undefined,
		clearChannelFocus: () => {},
		fileExtange: () => [[], new WeakMap<Blob, HTMLElement>()],
		pageTitle: () => {},
		getSidePannel: () => {},
		voiceAllowed: true,
		user: {nsfw_allowed: true},
		lookingguild: undefined,
		memberListUpdate: () => {},
	};

	const guild = {
		loadChannel: () => {},
		loadGuild: () => {},
		prevchannel: undefined,
		perminfo: {prevchannel: undefined, nsfwOk: true},
		properties: {name: "guild"},
		localuser,
	};

	Object.defineProperties(channel, {
		visible: {value: true, writable: true, configurable: true},
		canMessage: {value: true, writable: true, configurable: true},
		myhtml: {value: undefined, writable: true, configurable: true},
		guild: {value: guild, writable: true, configurable: true},
		localuser: {value: localuser, writable: true, configurable: true},
	});

	Object.assign(channel, {
		name: "general",
		owner: guild,
		isForum: () => false,
		isThread: () => false,
		member: undefined,
		nsfw: false,
		infinite: {
			delete: async () => {},
			getDiv: async () => document.createElement("div"),
			focus: async () => {},
		},
		rendertyping: () => {},
		makereplybox: () => {},
		getStoredDraft: () => undefined,
		collectBox: () => {},
		voiceMode: "VoiceOnly",
		setUpVoiceArea: async () => {},
		slowmode: async () => {},
	});

	return channel;
}

it("the refused first page re-asks once the cooldown passes", async () => {
	vi.useFakeTimers();
	const channel = refusedChannel();
	const cooldownMs = 30_000;
	armRateLimit(HISTORY, {retry_after: cooldownMs / 1000});
	const putmessages = vi.spyOn(channel, "putmessages").mockResolvedValue(undefined);
	const buildmessages = vi.spyOn(channel, "buildmessages").mockResolvedValue(undefined);

	void channel.tryfocusinfinate();
	await vi.advanceTimersByTimeAsync(cooldownMs - 1);
	expect(putmessages).not.toHaveBeenCalled();

	await vi.advanceTimersByTimeAsync(1);
	expect(putmessages).toHaveBeenCalledTimes(1);
	expect(buildmessages).toHaveBeenCalledTimes(1);
	// The skeleton comes down again only when a build actually lands; leave that to buildmessages.
});

it("a refusal that isn't a rate limit still waits before asking again, longer each time", async () => {
	vi.useFakeTimers();
	const channel = refusedChannel();
	(channel as unknown as {firstPageRefusals?: number}).firstPageRefusals = 2;
	const putmessages = vi.spyOn(channel, "putmessages").mockResolvedValue(undefined);
	vi.spyOn(channel, "buildmessages").mockResolvedValue(undefined);

	void channel.tryfocusinfinate();
	await vi.advanceTimersByTimeAsync(1_999);
	expect(putmessages).not.toHaveBeenCalled();

	await vi.advanceTimersByTimeAsync(1);
	expect(putmessages).toHaveBeenCalledTimes(1);
});

it("a rate-limited refusal waits only for the server's window, with no backoff on top", async () => {
	vi.useFakeTimers();
	const channel = refusedChannel();
	Object.assign(channel, {firstPageRefusals: 2, firstPageRateLimited: true});
	armRateLimit(HISTORY, {retry_after: 0.1});
	const putmessages = vi.spyOn(channel, "putmessages").mockResolvedValue(undefined);
	vi.spyOn(channel, "buildmessages").mockResolvedValue(undefined);

	void channel.tryfocusinfinate();
	await vi.advanceTimersByTimeAsync(100);

	expect(putmessages).toHaveBeenCalledTimes(1);
});

it("after the last refused attempt the pane says the messages couldn't load", async () => {
	const {I18n} = await import("./i18n");
	const channel = refusedChannel();
	(channel as unknown as {firstPageRefusals?: number}).firstPageRefusals = 3;

	await channel.tryfocusinfinate();

	const note = document.getElementById("scrollWrap")!.querySelector("h2");
	expect(note).not.toBeNull();
	expect(note!.textContent).toBe(I18n.messagesLoadFailed());
	expect(document.getElementById("loadingdiv")!.classList.contains("loading")).toBe(false);
});

it("a newer build's token bump cancels the pending re-ask", async () => {
	vi.useFakeTimers();
	const channel = refusedChannel();
	const putmessages = vi.spyOn(channel, "putmessages").mockResolvedValue(undefined);
	const buildmessages = vi.spyOn(channel, "buildmessages").mockResolvedValue(undefined);

	void channel.tryfocusinfinate();
	// getHTML's open of the same channel bumps the token instead of scheduling a re-ask.
	(channel as {beginFirstPageOpen: () => void}).beginFirstPageOpen();
	await vi.advanceTimersByTimeAsync(60_000);

	expect(putmessages).not.toHaveBeenCalled();
	expect(buildmessages).not.toHaveBeenCalled();
});

it("getHTML's build path starts a fresh first-page open", async () => {
	const channel = scaffoldedChannel();
	(channel as unknown as {firstPageRefusals?: number}).firstPageRefusals = 2;
	const begin = vi.spyOn(channel as {beginFirstPageOpen: () => void}, "beginFirstPageOpen");
	const putmessages = vi.spyOn(channel, "putmessages").mockResolvedValue(undefined);
	const buildmessages = vi.spyOn(channel, "buildmessages").mockResolvedValue(undefined);

	await channel.getHTML(false, true);

	expect(begin).toHaveBeenCalledTimes(1);
	expect(putmessages).toHaveBeenCalledTimes(1);
	expect(buildmessages).toHaveBeenCalledTimes(1);
	expect((channel as unknown as {firstPageRefusals?: number}).firstPageRefusals).toBe(0);
});

it("getHTML without a message fetch leaves the first-page state alone", async () => {
	const channel = scaffoldedChannel();
	(channel as unknown as {firstPageRefusals?: number}).firstPageRefusals = 2;
	const begin = vi.spyOn(channel as {beginFirstPageOpen: () => void}, "beginFirstPageOpen");
	await channel.getHTML(false, false);
	expect(begin).not.toHaveBeenCalled();
	expect((channel as unknown as {firstPageRefusals?: number}).firstPageRefusals).toBe(2);
});

it("a re-tap scrolls to the newest message, except while the build it would race is in flight", async () => {
	const channel = scaffoldedChannel();
	const focus = vi.spyOn(channel.infinite, "focus");
	Object.assign(channel, {lastmessageid: "900"});
	Object.assign(channel.localuser, {channelfocus: channel});
	const skeleton = document.getElementById("loadingdiv")!;

	skeleton.classList.add("loading");
	await channel.getHTML(false);
	expect(focus).not.toHaveBeenCalled();

	skeleton.classList.remove("loading");
	await channel.getHTML(false);
	expect(focus).toHaveBeenCalledWith("900", false, true);
});
