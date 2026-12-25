import {afterEach, beforeEach, expect, it, vi} from "vitest";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
const {Localuser} = await import("./localuser");
const {Channel} = await import("./channel");
const {I18n} = await import("./i18n");
const {DRAFT_STORAGE_KEY} = await import("./utils/utils");

beforeEach(() => {
	localStorage.clear();
});

afterEach(() => {
	vi.restoreAllMocks();
	document.body.replaceChildren();
});

/** The minimal DOM nsfwPannel touches, plus a channel whose nsfw_allowed and
 * perminfo are set directly: localuser and perminfo are getters on Channel
 * (Object.assign cannot write them), so they land via defineProperty. */
function panelChannel(nsfwAllowed: boolean | null | undefined) {
	for (const id of ["scrollWrap", "typebox", "upload", "typediv", "sideDiv"]) {
		const el = document.createElement("div");
		el.id = id;
		document.body.append(el);
	}
	const localuser: {
		user: {nsfw_allowed: boolean | null | undefined};
		userinfo: {uid: string};
		channelfocus?: unknown;
		fileExtange: (
			files: Blob[],
			htmls: WeakMap<Blob, HTMLElement>,
		) => [Blob[], WeakMap<Blob, HTMLElement>];
		clearChannelFocus: () => void;
	} = {
		user: {nsfw_allowed: nsfwAllowed},
		userinfo: {uid: "u1"},
		fileExtange: vi.fn((): [Blob[], WeakMap<Blob, HTMLElement>] => [
			[],
			new WeakMap<Blob, HTMLElement>(),
		]),
		clearChannelFocus() {
			Localuser.prototype.clearChannelFocus.call(localuser as never);
		},
	};
	const channel = Object.assign(Object.create(Channel.prototype), {
		id: "c1",
		nsfw: true,
		infinite: {delete: vi.fn().mockResolvedValue(undefined)},
	}) as InstanceType<typeof Channel>;
	Object.defineProperty(channel, "localuser", {
		value: localuser,
		writable: true,
		configurable: true,
	});
	Object.defineProperty(channel, "perminfo", {
		value: {nsfwOk: false},
		writable: true,
		configurable: true,
	});
	// The Yes handler clears channelfocus before refetching; start it set so the clear is observable.
	localuser.channelfocus = channel;
	return channel;
}

function panelDom() {
	const panel = document.querySelector("#scrollWrap .messagecontainer");
	expect(panel, "nsfwPannel must leave its panel in the scroll wrap").not.toBeNull();
	return {
		titles: Array.from(panel!.querySelectorAll("h2")).map((h) => h.textContent),
		buttons: Array.from(panel!.querySelectorAll("button")),
	};
}

it("a server-declined user gets the not-allowed panel with a way back", () => {
	const channel = panelChannel(false);
	const back = vi.spyOn(window.history, "back").mockImplementation(() => {});

	channel.nsfwPannel();

	const {titles, buttons} = panelDom();
	expect(titles).toContain(I18n.channel.notAllowed());
	const backButtons = buttons.filter((b) => b.textContent === I18n.forum.back());
	expect(backButtons.length, "the declined panel must not dead-end").toBe(1);
	backButtons[0].click();
	expect(back).toHaveBeenCalledTimes(1);
});

it("an unknown nsfw_allowed gets the back-only panel, not an ask it could never pass", () => {
	const channel = panelChannel(null);

	channel.nsfwPannel();

	const {titles, buttons} = panelDom();
	// The shipped gate matrix keeps unknown values gated regardless of perminfo.nsfwOk
	// (channelNsfwAction), so an ask's Yes could never load the channel.
	expect(titles).toContain(I18n.channel.notAllowed());
	const backButtons = buttons.filter((b) => b.textContent === I18n.forum.back());
	expect(backButtons.length).toBe(1);
	expect(buttons.map((b) => b.textContent)).not.toContain(I18n.yes());
});

it("an undefined nsfw_allowed behaves like null", () => {
	const channel = panelChannel(undefined);

	channel.nsfwPannel();

	const {titles, buttons} = panelDom();
	expect(titles).toContain(I18n.channel.notAllowed());
	const backButtons = buttons.filter((b) => b.textContent === I18n.forum.back());
	expect(backButtons.length).toBe(1);
	expect(buttons.map((b) => b.textContent)).not.toContain(I18n.yes());
});

it("the ask's Yes confirms per-session and loads the channel", () => {
	const channel = panelChannel(true);
	const getHTML = vi.spyOn(channel, "getHTML").mockResolvedValue(undefined);
	document.getElementById("typebox")!.textContent = "saved draft";

	channel.nsfwPannel();

	const {titles, buttons} = panelDom();
	expect(titles).toContain(I18n.channel.nsfwAsk());
	const yes = buttons.find((b) => b.textContent === I18n.yes());
	expect(yes).not.toBeUndefined();
	yes!.click();
	expect((channel as unknown as {perminfo: {nsfwOk: boolean}}).perminfo.nsfwOk).toBe(true);
	expect(
		(channel as unknown as {localuser: {channelfocus?: unknown}}).localuser.channelfocus,
	).toBeUndefined();
	expect(channel.textSave).toBe("saved draft");
	expect(channel.infinite.delete).toHaveBeenCalledTimes(1);
	expect(getHTML).toHaveBeenCalledWith(true, true);
});

it("an allowed user with the block action gets the blocked panel and a way back", () => {
	localStorage.setItem("userPreferences", JSON.stringify({nsfwAction: "block"}));
	const channel = panelChannel(true);
	const back = vi.spyOn(window.history, "back").mockImplementation(() => {});

	channel.nsfwPannel();

	const {titles, buttons} = panelDom();
	expect(titles).toContain(I18n.channel.nsfwBlocked());
	const backButtons = buttons.filter((b) => b.textContent === I18n.forum.back());
	expect(backButtons.length).toBe(1);
	backButtons[0].click();
	expect(back).toHaveBeenCalledTimes(1);
});

/** Sets up an open text channel with the DOM and stubs updateChannel + getHTML touch so live
 * CHANNEL_UPDATE nsfw flips can run through the real paths without network calls. */
function liveNsfwChannel({
	nsfw,
	nsfwAllowed,
	nsfwOk = false,
	focused = true,
}: {
	nsfw: boolean;
	nsfwAllowed: boolean;
	nsfwOk?: boolean;
	focused?: boolean;
}) {
	for (const id of [
		"scrollWrap",
		"realbox",
		"typebox",
		"upload",
		"typediv",
		"sideDiv",
		"loadingdiv",
		"chatArea",
		"voiceArea",
		"channelTopic",
		"typing",
		"gifTB",
		"stickerTB",
		"emojiTB",
		"mobileSend",
	]) {
		const el = document.createElement("div");
		el.id = id;
		document.body.append(el);
	}
	const typebox = document.getElementById("typebox") as HTMLDivElement & {
		markdown?: {owner: unknown; txt: string; boxEnabled: boolean; boxupdate: () => void};
	};
	typebox.markdown = {owner: undefined, txt: "", boxEnabled: true, boxupdate: vi.fn()};

	let trayFiles: Blob[] = [];
	let trayHtmls = new WeakMap<Blob, HTMLElement>();
	const localuser = {
		user: {id: "u1", nsfw_allowed: nsfwAllowed},
		userinfo: {uid: "u1"},
		channelids: new Map(),
		channelfocus: undefined as unknown,
		lookingguild: undefined as unknown,
		instanceConfig: {},
		voiceAllowed: false,
		fileExtange: vi.fn((files: Blob[], htmls: WeakMap<Blob, HTMLElement>) => {
			const prev: [Blob[], WeakMap<Blob, HTMLElement>] = [trayFiles, trayHtmls];
			trayFiles = files;
			trayHtmls = htmls;
			return prev;
		}),
		clearChannelFocus() {
			Localuser.prototype.clearChannelFocus.call(localuser as never);
		},
		pageTitle: vi.fn(),
		getSidePannel: vi.fn(() => {
			document.getElementById("sideDiv")!.textContent = "members";
		}),
	};
	const guild = {
		id: "g1",
		properties: {name: "Guild", owner_id: "u1"},
		localuser,
		roleids: new Map(),
		perminfo: {prevchannel: ""},
		prevchannel: undefined as unknown,
		loadGuild: vi.fn(),
		loadChannel: vi.fn(),
	};
	const infinite = {
		delete: vi.fn().mockResolvedValue(undefined),
		focus: vi.fn(),
	};
	const channel = Object.assign(Object.create(Channel.prototype), {
		id: "c1",
		guild_id: "g1",
		name: "general",
		type: 0,
		nsfw,
		topic: "",
		files: [],
		htmls: new WeakMap(),
		rate_limit_per_user: 0,
		permission_overwrites: new Map(),
		messages: new Map(),
		idToNext: new Map(),
		boxMap: new Map(),
		typingmap: new Map(),
		nameSpan: {deref: () => undefined},
		owner: guild,
		infinite,
		renderIcon: vi.fn(),
		fireEvents: vi.fn(),
		makereplybox: vi.fn(),
		putmessages: vi.fn().mockResolvedValue(undefined),
		buildmessages: vi.fn().mockResolvedValue(undefined),
	}) as InstanceType<typeof Channel>;
	Object.defineProperty(channel, "perminfo", {
		value: {nsfwOk},
		writable: true,
		configurable: true,
	});
	Object.defineProperty(channel, "visible", {value: true, configurable: true});
	Object.defineProperty(channel, "canMessage", {value: true, configurable: true});
	vi.spyOn(channel, "hasPermission").mockReturnValue(true);

	localuser.lookingguild = guild;
	if (focused) localuser.channelfocus = channel;
	return {
		channel,
		localuser,
		infinite,
		setTray: (files: Blob[], htmls = new WeakMap<Blob, HTMLElement>()) => {
			trayFiles = files;
			trayHtmls = htmls;
		},
		getTray: () => trayFiles,
	};
}

it("turning an open channel NSFW replaces loaded messages with the NSFW panel and hides #typediv", () => {
	const {channel, infinite} = liveNsfwChannel({nsfw: false, nsfwAllowed: false});
	const loaded = document.createElement("div");
	loaded.classList.add("messagecontainer");
	loaded.textContent = "secret message";
	document.getElementById("scrollWrap")!.append(loaded);
	document.getElementById("sideDiv")!.textContent = "members";
	document.getElementById("typediv")!.style.visibility = "visible";
	document.getElementById("typebox")!.contentEditable = "plaintext-only";
	document.getElementById("loadingdiv")!.classList.add("loading");
	const collectBox = vi.spyOn(channel, "collectBox");
	const genBefore = Channel.genid;

	channel.updateChannel({type: 0, nsfw: true} as never);

	expect(Channel.genid).toBeGreaterThan(genBefore);
	expect(collectBox).not.toHaveBeenCalled();
	expect(infinite.delete).toHaveBeenCalledTimes(1);
	expect(document.getElementById("loadingdiv")!.classList.contains("loading")).toBe(false);
	expect(document.getElementById("scrollWrap")!.textContent).not.toContain("secret message");
	const {titles} = panelDom();
	expect(titles).toContain(I18n.channel.notAllowed());
	expect(document.getElementById("sideDiv")!.textContent).toBe("");
	expect(document.getElementById("typediv")!.style.visibility).toBe("hidden");
	expect(document.getElementById("upload")!.style.visibility).toBe("hidden");
	expect(document.getElementById("typebox")!.contentEditable).toBe("false");
	expect(document.getElementById("gifTB")!.style.display).toBe("none");
});

it("navigating away after a live NSFW flip preserves the composer draft, stored draft, and attachments", () => {
	const {channel, localuser, setTray} = liveNsfwChannel({nsfw: false, nsfwAllowed: false});
	const typebox = document.getElementById("typebox")!;
	typebox.textContent = "half written message";
	const attachment = new Blob(["abc"], {type: "text/plain"});
	setTray([attachment]);

	channel.updateChannel({type: 0, nsfw: true} as never);
	localuser.clearChannelFocus();

	expect(channel.textSave).toBe("half written message");
	expect(JSON.parse(localStorage.getItem(DRAFT_STORAGE_KEY) ?? "{}")["u1:c1"]).toBe(
		"half written message",
	);
	expect(channel.files).toEqual([attachment]);
});

it("a gate -> ungate round-trip restores the composer draft and attachments", async () => {
	const {channel, setTray, getTray} = liveNsfwChannel({nsfw: false, nsfwAllowed: false});
	const typebox = document.getElementById("typebox")!;
	typebox.textContent = "keep this draft";
	const attachment = new Blob(["xyz"], {type: "image/png"});
	setTray([attachment]);

	channel.updateChannel({type: 0, nsfw: true} as never);
	expect(document.getElementById("typediv")!.style.visibility).toBe("hidden");

	channel.updateChannel({type: 0, nsfw: false} as never);
	await vi.waitFor(() => {
		expect(document.getElementById("typediv")!.style.visibility).toBe("visible");
	});
	expect(typebox.textContent).toBe("keep this draft");
	expect(getTray()).toEqual([attachment]);
});

it("clearing NSFW on a gated open channel removes the panel, restores #typediv, and reloads without pushing history", async () => {
	const {channel, localuser} = liveNsfwChannel({nsfw: true, nsfwAllowed: false});
	const pushState = vi.spyOn(window.history, "pushState");
	channel.nsfwPannel();
	expect(document.getElementById("typediv")!.style.visibility).toBe("hidden");
	expect(panelDom().titles).toContain(I18n.channel.notAllowed());

	channel.updateChannel({type: 0, nsfw: false} as never);

	await vi.waitFor(() => {
		expect(document.getElementById("typediv")!.style.visibility).toBe("visible");
	});
	expect(document.querySelector("#scrollWrap .messagecontainer")).toBeNull();
	expect(document.getElementById("typebox")!.contentEditable).not.toBe("false");
	expect(localuser.getSidePannel).toHaveBeenCalledTimes(1);
	expect(localuser.channelfocus).toBe(channel);
	expect(pushState).not.toHaveBeenCalled();
});

it("does not reload or show the NSFW panel when live NSFW flips do not change the gate state", () => {
	localStorage.setItem("userPreferences", JSON.stringify({nsfwAction: "show"}));
	const {channel} = liveNsfwChannel({nsfw: false, nsfwAllowed: true});
	const loaded = document.createElement("div");
	loaded.classList.add("messagecontainer");
	loaded.textContent = "visible message";
	document.getElementById("scrollWrap")!.append(loaded);
	document.getElementById("typediv")!.style.visibility = "visible";
	const getHTML = vi.spyOn(channel, "getHTML");

	channel.updateChannel({type: 0, nsfw: true} as never);
	expect(document.getElementById("scrollWrap")!.textContent).toContain("visible message");
	expect(document.getElementById("typediv")!.style.visibility).toBe("visible");

	channel.updateChannel({type: 0, nsfw: false} as never);
	expect(getHTML).not.toHaveBeenCalled();
});

it("ignores live NSFW flips for channels that are not currently focused", () => {
	const {channel} = liveNsfwChannel({nsfw: false, nsfwAllowed: false, focused: false});
	document.getElementById("typediv")!.style.visibility = "visible";
	const nsfwPannel = vi.spyOn(channel, "nsfwPannel");
	const getHTML = vi.spyOn(channel, "getHTML");

	channel.updateChannel({type: 0, nsfw: true} as never);
	channel.updateChannel({type: 0, nsfw: false} as never);

	expect(nsfwPannel).not.toHaveBeenCalled();
	expect(getHTML).not.toHaveBeenCalled();
	expect(document.getElementById("typediv")!.style.visibility).toBe("visible");
});
