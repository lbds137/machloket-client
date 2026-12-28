import {afterEach, expect, it, onTestFinished, vi} from "vitest";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
const {Localuser} = await import("./localuser");
const {Channel} = await import("./channel");
const {Discovery} = await import("./discovery");

afterEach(() => {
	vi.restoreAllMocks();
});

/** The focused channel's view, with its scroller and jump stubbed: records where each build
 * of the message list was centred. */
function focusedChannel() {
	for (const id of ["scrollWrap", "loadingdiv"]) {
		const el = document.createElement("div");
		el.id = id;
		document.body.append(el);
		onTestFinished(() => el.remove());
	}
	const builtAround: string[] = [];
	const localuser: {channelfocus?: unknown} = {};
	const channel = Object.assign(Object.create(Channel.prototype), {
		id: "200",
		owner: {localuser},
		messages: new Map([["3", {id: "3"}]]),
		idToPrev: new Map(),
		idToNext: new Map(),
		lastreadmessageid: "3",
		infinite: {
			getDiv: async (id: string) => {
				builtAround.push(id);
				return document.createElement("div");
			},
		},
		focus: async () => {},
	}) as InstanceType<typeof Channel>;
	localuser.channelfocus = channel;
	return {channel, builtAround};
}

it("a message arriving while a jump looks up its target doesn't take the jump's place", async () => {
	const {channel, builtAround} = focusedChannel();
	let found!: () => void;
	vi.spyOn(channel, "getmessage").mockReturnValueOnce(
		new Promise((res) => (found = () => res(undefined))),
	);

	const jump = channel.buildmessages("5"); // a link to a message not loaded yet
	// A message arrives meanwhile (messageCreate builds the list when none is being built).
	const arrival = channel.infinitefocus ? undefined : channel.tryfocusinfinate();
	found();
	await Promise.all([jump, arrival]);

	expect(builtAround).toEqual(["5"]);
});

it("a build for a channel no longer in view lets the next visit build again", async () => {
	const {channel} = focusedChannel();
	channel.localuser.channelfocus = undefined;

	await channel.tryfocusinfinate();

	expect(channel.infinitefocus).toBe(false);
});

it("a failed jump at the end of a build takes the skeleton down and lets the next build run", async () => {
	const {channel} = focusedChannel();
	document.getElementById("loadingdiv")!.classList.add("loading");
	Object.assign(channel, {focus: () => Promise.reject(new TypeError("Failed to fetch"))});

	await channel.tryfocusinfinate().catch(() => {});

	expect(document.getElementById("loadingdiv")!.classList.contains("loading")).toBe(false);
	expect(channel.infinitefocus).toBe(false);
});

it("a build overtaken by something other than a newer build lets the next one run", async () => {
	const {channel} = focusedChannel();
	let found!: () => void;
	vi.spyOn(channel, "getmessage").mockReturnValueOnce(
		new Promise((res) => (found = () => res(undefined))),
	);

	const jump = channel.buildmessages("5");
	Channel.genid++; // a newer open overtakes this build; it builds nothing of this channel's
	found();
	await jump;

	expect(channel.infinitefocus).toBe(false);
});

/** Focused channel wired to real Localuser.clearChannelFocus and real Channel.focus so tests
 * exercise the full navigation-away path without touching the network. */
function realFocusChannel() {
	for (const id of ["scrollWrap", "loadingdiv"]) {
		const el = document.createElement("div");
		el.id = id;
		document.body.append(el);
		onTestFinished(() => el.remove());
	}
	const builtAround: string[] = [];
	const infiniteFocus = vi.fn(async () => {});
	const infiniteDelete = vi.fn(async () => {});
	const getHTML = vi.fn(async () => {});
	const localuser = Object.create(Localuser.prototype) as InstanceType<typeof Localuser>;
	const channel = Object.assign(Object.create(Channel.prototype), {
		id: "200",
		owner: {localuser},
		messages: new Map([["3", {id: "3"}]]),
		idToPrev: new Map(),
		idToNext: new Map(),
		lastreadmessageid: "3",
		lastmessageid: "3",
		collectBox: vi.fn(),
		getHTML,
		infinite: {
			getDiv: async (id: string) => {
				builtAround.push(id);
				return document.createElement("div");
			},
			focus: infiniteFocus,
			delete: infiniteDelete,
			addedBottom: async () => {},
		},
	}) as InstanceType<typeof Channel>;
	localuser.channelfocus = channel;
	return {channel, localuser, builtAround, infiniteFocus, getHTML};
}

it("clearChannelFocus abandons an in-flight tryfocusinfinate before it clears non-channel views", async () => {
	const {channel, localuser, builtAround} = realFocusChannel();
	let found!: () => void;
	vi.spyOn(channel, "getmessage").mockReturnValueOnce(
		new Promise((res) => (found = () => res(undefined))),
	);

	const build = channel.buildmessages("5");
	localuser.clearChannelFocus();
	const nonChannelView = document.createElement("div");
	nonChannelView.classList.add("messagecontainer");
	document.getElementById("scrollWrap")!.append(nonChannelView);

	found();
	await build;

	expect(nonChannelView.isConnected).toBe(true);
	expect(builtAround).toEqual([]);
	expect(channel.infinitefocus).toBe(false);
});

it("clearChannelFocus abandons an in-flight openMessages before buildmessages runs", async () => {
	const {channel, localuser} = realFocusChannel();
	for (const id of ["typediv", "typebox"]) {
		const el = document.createElement("div");
		el.id = id;
		document.body.append(el);
		onTestFinished(() => el.remove());
	}
	let finishMessages!: () => void;
	const buildmessages = vi.spyOn(channel, "buildmessages").mockResolvedValue(undefined);
	const makereplybox = vi.spyOn(channel, "makereplybox").mockImplementation(() => {});
	Object.assign(channel, {
		rendertyping: () => {},
		refreshComposerLock: () => {},
		focusComposer: () => {},
		beginFirstPageOpen: () => {},
		putmessages: () => new Promise<void>((res) => (finishMessages = res)),
	});

	const openGen = ++Channel.genid;
	const opening = (
		channel as unknown as {openMessages: (id: number, getMessages: boolean) => Promise<void>}
	).openMessages(openGen, true);
	localuser.clearChannelFocus();
	finishMessages();
	await opening;

	expect(makereplybox).not.toHaveBeenCalled();
	expect(buildmessages).not.toHaveBeenCalled();
});

it("tryfocusinfinate's focus does not reopen the channel or clear another view's skeleton after leaving", async () => {
	const {channel, localuser, infiniteFocus, getHTML} = realFocusChannel();
	let finishGetMessages!: () => void;
	const getMessages = vi
		.spyOn(channel, "getMessages")
		.mockReturnValueOnce(new Promise<void>((res) => (finishGetMessages = res)));
	const loading = document.getElementById("loadingdiv")!;
	loading.classList.add("loading");

	const build = channel.tryfocusinfinate();
	await vi.waitFor(() => expect(getMessages).toHaveBeenCalled());

	// User navigates to another view (or another channel that has its own skeleton up).
	localuser.clearChannelFocus();
	loading.classList.add("loading");

	finishGetMessages();
	await build;

	expect(getHTML).not.toHaveBeenCalled();
	expect(infiniteFocus).not.toHaveBeenCalled();
	expect(loading.classList.contains("loading")).toBe(true);
	expect(channel.infinitefocus).toBe(false);
});

it("slow in-channel focus (>300ms) does not touch #loadingdiv or leak rejection after leaving", async () => {
	vi.useFakeTimers();
	onTestFinished(() => {
		vi.useRealTimers();
	});
	const {channel, localuser, infiniteFocus, getHTML} = realFocusChannel();
	const unhandled: unknown[] = [];
	const onUnhandled = (e: PromiseRejectionEvent) => {
		e.preventDefault();
		unhandled.push(e.reason);
	};
	window.addEventListener("unhandledrejection", onUnhandled);
	onTestFinished(() => window.removeEventListener("unhandledrejection", onUnhandled));

	let rejectGetMessages!: (err: unknown) => void;
	vi.spyOn(channel, "getMessages").mockReturnValueOnce(
		new Promise<void>((_, rej) => (rejectGetMessages = rej)),
	);
	const loading = document.getElementById("loadingdiv")!;

	const build = channel.tryfocusinfinate();
	await vi.advanceTimersByTimeAsync(0);
	localuser.clearChannelFocus();

	await vi.advanceTimersByTimeAsync(350);
	expect(loading.classList.contains("loading")).toBe(false);

	rejectGetMessages(new TypeError("Failed to fetch"));
	await build;
	await vi.advanceTimersByTimeAsync(0);

	expect(getHTML).not.toHaveBeenCalled();
	expect(infiniteFocus).not.toHaveBeenCalled();
	expect(unhandled).toEqual([]);
	expect(channel.infinitefocus).toBe(false);
});

it("slow in-channel focus (>300ms) keeps another view's skeleton and swallows stale rejection if left after 300ms", async () => {
	vi.useFakeTimers();
	onTestFinished(() => {
		vi.useRealTimers();
	});
	const {channel, localuser, infiniteFocus, getHTML} = realFocusChannel();
	let rejectGetMessages!: (err: unknown) => void;
	vi.spyOn(channel, "getMessages").mockReturnValueOnce(
		new Promise<void>((_, rej) => (rejectGetMessages = rej)),
	);
	const loading = document.getElementById("loadingdiv")!;

	const build = channel.tryfocusinfinate();
	await vi.advanceTimersByTimeAsync(350);
	expect(loading.classList.contains("loading")).toBe(true);

	// User navigates away after the 300ms skeleton appeared and the new view owns #loadingdiv.
	localuser.clearChannelFocus();
	loading.classList.add("loading");

	rejectGetMessages(new TypeError("Failed to fetch"));
	await build;

	expect(loading.classList.contains("loading")).toBe(true);
	expect(getHTML).not.toHaveBeenCalled();
	expect(infiniteFocus).not.toHaveBeenCalled();
	expect(channel.infinitefocus).toBe(false);
});

it("in-channel goToBottom does not reopen after leaving, while explicit goToBottom still opens", async () => {
	const {channel, localuser, infiniteFocus, getHTML} = realFocusChannel();
	let finishGetMessages!: () => void;
	vi.spyOn(channel, "getMessages")
		.mockReturnValueOnce(new Promise<void>((res) => (finishGetMessages = res)))
		.mockResolvedValueOnce(undefined);

	// In-channel caller (e.g. Escape / own-message scroll): leaving mid-fetch must not reopen.
	const inChannel = channel.goToBottom({openIfClosed: false});
	localuser.clearChannelFocus();
	finishGetMessages();
	await inChannel;

	expect(getHTML).not.toHaveBeenCalled();
	expect(infiniteFocus).not.toHaveBeenCalled();

	// Explicit caller (e.g. clicking a markdown channel link) still opens the target channel.
	await channel.goToBottom();

	expect(getHTML).toHaveBeenCalledWith(true);
	expect(infiniteFocus).toHaveBeenCalledWith("3", false, true);
});

it("Discovery.makeMenu delegates focus cleanup to clearChannelFocus when a channel is open", async () => {
	const before = location.href;
	onTestFinished(() => history.replaceState(history.state, "", before));
	for (const id of [
		"channelTopic",
		"loadingdiv",
		"scrollWrap",
		"channels",
		"servertd",
		"serverName",
	]) {
		const el = document.createElement("div");
		el.id = id;
		document.body.append(el);
		onTestFinished(() => el.remove());
	}
	const localuser = Object.create(Localuser.prototype) as InstanceType<typeof Localuser>;
	Object.assign(localuser, {guildids: new Map(), pageTitle: () => {}, getSidePannel: () => {}});
	const myhtml = document.createElement("div");
	myhtml.classList.add("viewChannel");
	const collectBox = vi.fn();
	const del = vi.fn(async () => {});
	localuser.channelfocus = {collectBox, myhtml, infinite: {delete: del}} as never;
	const genBefore = Channel.genid;

	vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(Response.json({guilds: [], total: 0}));
	const discovery = Object.assign(Object.create(Discovery.prototype), {
		owner: {
			info: {api: "http://discover.test/api/v9", cdn: "http://discover.test"},
			headers: {},
			localuser,
		},
		context: {bindContextmenu: () => {}},
	}) as InstanceType<typeof Discovery>;

	await discovery.makeMenu();

	expect(localuser.channelfocus).toBeUndefined();
	expect(Channel.genid).toBe(genBefore + 1);
	expect(collectBox).toHaveBeenCalledTimes(1);
	expect(myhtml.classList.contains("viewChannel")).toBe(false);
	expect(del).toHaveBeenCalledTimes(1);
});
