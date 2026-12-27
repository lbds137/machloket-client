import {afterEach, expect, it, vi} from "vitest";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("./localuser");
const {Embed, applyGifPlayback} = await import("./embed");
const {DEFAULT_ANIMATE_GIFS, UserPreferences} = await import("./utils/storage/userPreferences");
const {Message} = await import("./message");
const {dmMessage} = await import("./test/interactionFixture");
const {I18n} = await import("./i18n");
await I18n.done;
type Args = ConstructorParameters<typeof Embed>;

afterEach(() => vi.restoreAllMocks());

const LINK = "https://tenor.com/view/cat-dance-123";

function embed(json: object) {
	const refreshIfNeeded = vi.fn(async (url: string) => url);
	const owner = {
		channel: {guild: {localuser: {refreshIfNeeded, info: {cdn: "https://cdn.example"}}}},
	};
	return new Embed(json as unknown as Args[0], owner as unknown as Args[1]);
}

/** What Discord sends for a Tenor link: the looping video, with a still as its thumbnail. */
const gifv = {
	type: "gifv",
	url: LINK,
	video: {
		url: "https://media.tenor.com/abc/cat.mp4",
		proxy_url: "https://cdn.example/proxy/cat.mp4",
		width: 498,
		height: 280,
	},
	thumbnail: {
		url: "https://media.tenor.com/abc/cat.png",
		proxy_url: "https://cdn.example/proxy/cat.png",
		width: 498,
		height: 280,
	},
};

it("a GIF embed plays its video muted and looping, from the proxy, with its still as poster", () => {
	vi.spyOn(Embed, "gifPlaybackMode").mockResolvedValue("never");
	const video = embed(gifv).generateHTML().querySelector("video");

	expect(video).not.toBeNull();
	expect(video?.src).toBe("https://cdn.example/proxy/cat.mp4");
	expect(video?.poster).toBe("https://cdn.example/proxy/cat.png");
	expect(video?.muted).toBe(true);
	expect(video?.loop).toBe(true);
	// Scaled into the same box as an image embed.
	expect(video?.style.width).toBe("288px");
});

it("a GIF embed without a video shows its still", () => {
	const html = embed({...gifv, video: undefined}).generateHTML();

	expect(html.querySelector("video")).toBeNull();
	expect(html.querySelector("img")).not.toBeNull();
});

it("a GIF embed's video must be http(s): any other scheme falls back to the still", () => {
	const html = embed({
		...gifv,
		video: {url: "javascript:alert(1)", width: 10, height: 10},
	}).generateHTML();

	expect(html.querySelector("video")).toBeNull();
	expect(html.querySelector("img")).not.toBeNull();
});

it("an image or GIF that draws its own link stands in for the link's text", () => {
	expect(embed(gifv).replacesLinkText(LINK)).toBe(true);
	expect(embed({...gifv, video: undefined}).replacesLinkText(LINK)).toBe(true);
	expect(embed({type: "image", url: LINK, thumbnail: gifv.thumbnail}).replacesLinkText(LINK)).toBe(
		true,
	);
	// Another url's media leaves this link's text alone.
	expect(embed(gifv).replacesLinkText("https://elsewhere.example/")).toBe(false);
});

it("an image or GIF with nothing to draw keeps the link's text", () => {
	expect(embed({type: "gifv", url: LINK}).replacesLinkText(LINK)).toBe(false);
	expect(embed({type: "image", url: LINK}).replacesLinkText(LINK)).toBe(false);
	expect(
		embed({type: "gifv", url: LINK, video: {url: "javascript:alert(1)"}}).replacesLinkText(LINK),
	).toBe(false);
});

it("cards other than image and GIF never stand in for the text", () => {
	for (const type of ["video", "article", "link", "rich"]) {
		expect(embed({...gifv, type}).replacesLinkText(LINK)).toBe(false);
	}
});

it("'Play GIFs: always' starts the video at once", () => {
	const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
	const video = document.createElement("video");

	applyGifPlayback(video, "always");

	expect(video.autoplay).toBe(true);
	expect(play).toHaveBeenCalled();
});

it("'Play GIFs: on hover' plays on hover or keyboard focus and stops when left", () => {
	const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
	const pause = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
	const video = document.createElement("video");

	applyGifPlayback(video, "hover");
	expect(video.autoplay).toBe(false);
	expect(play).not.toHaveBeenCalled();
	// Not hover-only: a keyboard user reaches the same playback by focus.
	expect(video.tabIndex).toBe(0);

	video.dispatchEvent(new Event("mouseenter"));
	expect(play).toHaveBeenCalledTimes(1);
	video.dispatchEvent(new Event("mouseleave"));
	expect(pause).toHaveBeenCalledTimes(1);
	video.dispatchEvent(new FocusEvent("focus"));
	expect(play).toHaveBeenCalledTimes(2);
	video.dispatchEvent(new FocusEvent("blur"));
	expect(pause).toHaveBeenCalledTimes(2);
});

it("on hover, leaving with the pointer doesn't stop a GIF that has keyboard focus", () => {
	vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
	const pause = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
	const video = document.createElement("video");

	applyGifPlayback(video, "hover");
	video.dispatchEvent(new FocusEvent("focus"));
	video.dispatchEvent(new Event("mouseenter"));
	video.dispatchEvent(new Event("mouseleave"));
	expect(pause).not.toHaveBeenCalled();
	// Nor does a blur stop it while the pointer is on it.
	video.dispatchEvent(new Event("mouseenter"));
	video.dispatchEvent(new FocusEvent("blur"));
	expect(pause).not.toHaveBeenCalled();
	video.dispatchEvent(new Event("mouseleave"));
	expect(pause).toHaveBeenCalledTimes(1);
});

it("a drawn GIF plays as the Play GIFs setting says", async () => {
	stubReducedMotion(false);
	const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
	vi.spyOn(Embed, "gifPlaybackMode").mockResolvedValue("always");
	const alwaysDiv = embed(gifv).generateHTML();
	document.body.append(alwaysDiv);
	try {
		const always = alwaysDiv.querySelector("video");
		// Flush Embed.gifPlaybackMode() microtasks before the fake cdn.example URL errors over the network.
		await Promise.resolve();
		await Promise.resolve();
		expect(always?.autoplay).toBe(true);
		expect(play).toHaveBeenCalled();
	} finally {
		alwaysDiv.remove();
	}

	vi.spyOn(Embed, "gifPlaybackMode").mockResolvedValue("hover");
	const hover = embed(gifv).generateHTML().querySelector("video");
	await Promise.resolve();
	await Promise.resolve();
	expect(hover?.tabIndex).toBe(0);
	expect(hover?.autoplay).toBe(false);
});

it.each([
	[
		"the original's address",
		{url: "https://media.example/abc/cat.gif?t=1", proxy_url: "https://cdn.example/p/cat.gif"},
		"https://media.example/abc/cat.gif",
	],
	[
		"its proxy's address when proxy-only",
		{proxy_url: "https://cdn.example/p/cat.gif?x=1"},
		"https://cdn.example/p/cat.gif",
	],
])("a favourite animated image is keyed by %s", async (_, image, key) => {
	const favorites = {hasGif: vi.fn(() => false), favoriteGif: vi.fn(), unfavoriteGif: vi.fn()};
	const refreshIfNeeded = vi.fn(async (url: string) => url);
	const owner = {
		localuser: {favorites},
		channel: {guild: {localuser: {refreshIfNeeded, info: {cdn: "https://cdn.example"}}}},
	};
	const json = {type: "image", url: LINK, image: {...image, width: 200, height: 100}};
	const div = new Embed(json as unknown as Args[0], owner as unknown as Args[1]).generateHTML();

	const star = await vi.waitFor(() => {
		const found = div.querySelector<HTMLElement>(".svg-gifstar");
		if (!found) throw new Error("no favourite star yet");
		return found;
	});
	star.click();

	expect(favorites.favoriteGif).toHaveBeenCalledWith(key, {src: key, width: 200, height: 100});
});

it("a GIF whose Play GIFs setting can't be read plays on hover, the setting's default", async () => {
	const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
	vi.spyOn(Embed, "gifPlaybackMode").mockRejectedValue(new Error("preferences unavailable"));
	const video = embed(gifv).generateHTML().querySelector("video")!;
	await vi.waitFor(() => {
		video.dispatchEvent(new Event("mouseenter"));
		expect(play).toHaveBeenCalled();
	});
	expect(video.autoplay).toBe(false);
});

it("a GIF with a poster loads nothing until it plays, and is labelled and inline", () => {
	vi.spyOn(Embed, "gifPlaybackMode").mockResolvedValue("never");
	const video = embed(gifv).generateHTML().querySelector("video");

	expect(video?.preload).toBe("none");
	expect(video?.playsInline).toBe(true);
	expect(video?.getAttribute("aria-label")).toBeTruthy();
});

it("a GIF's urls fall back past a bad proxy, and a bad size falls back to the still's", () => {
	vi.spyOn(Embed, "gifPlaybackMode").mockResolvedValue("never");
	const host = document.createElement("div");
	host.append(
		embed({
			...gifv,
			video: {
				proxy_url: "javascript:alert(1)",
				url: "https://media.tenor.com/a.mp4",
				width: -10,
				height: 5,
			},
			thumbnail: {...gifv.thumbnail, proxy_url: "data:image/png;base64,AAAA"},
		}).generateHTML(),
	);
	// Falling back past the bad proxy lands on a foreign host: waits for Load first.
	expect(host.querySelector("video")).toBeNull();
	host.querySelector<HTMLButtonElement>(".mediaGate button")!.click();
	const video = host.querySelector("video");

	expect(video?.src).toBe("https://media.tenor.com/a.mp4");
	expect(video?.poster).toBe("https://media.tenor.com/abc/cat.png");
	expect(video?.style.width).toBe("288px");
});

it("urls with credentials are refused", () => {
	const html = embed({
		type: "gifv",
		url: LINK,
		video: {url: "https://u:p@cdn.example/cat.mp4"},
	});
	expect(html.replacesLinkText(LINK)).toBe(false);
	expect(html.generateHTML().querySelector("video, img")).toBeNull();
});

it("a GIF without a still preloads its first frame, and a tall or small GIF keeps its shape", () => {
	vi.spyOn(Embed, "gifPlaybackMode").mockResolvedValue("never");
	const video = (size: object, still?: object) =>
		embed({type: "gifv", url: LINK, video: {url: "https://cdn.example/a.mp4", ...size}, ...still})
			.generateHTML()
			.querySelector("video");

	expect(video({width: 100, height: 100})?.preload).toBe("metadata");
	expect(video({width: 200, height: 576})?.style.width).toBe("100px");
	expect(video({width: 100, height: 100})?.style.width).toBe("100px");
});

it("a url that isn't a string is refused", () => {
	expect(
		embed({type: "image", url: LINK, image: {url: ["https://i.example/a.png"]}}).replacesLinkText(
			LINK,
		),
	).toBe(false);
});

it("an empty message is never a link an embed stands in for", () => {
	expect(embed({...gifv, url: ""}).replacesLinkText("")).toBe(false);
});

// The predicate and the drawing read the same urls: whenever the text is hidden, media is drawn.
it("an embed hides the link's text exactly when it draws media", () => {
	vi.spyOn(Embed, "gifPlaybackMode").mockResolvedValue("never");
	const thumb = (u: object) => ({width: 100, height: 100, ...u});
	const cases: object[] = [
		gifv,
		{type: "gifv", url: LINK},
		{type: "gifv", url: LINK, thumbnail: thumb({url: "javascript:alert(1)"})},
		{type: "image", url: LINK, thumbnail: thumb({proxy_url: "", url: "https://i.example/a.png"})},
		{type: "image", url: LINK, thumbnail: thumb({url: "/relative.png"})},
		{type: "image", url: LINK, thumbnail: thumb({url: "data:image/png;base64,AAAA"})},
		{type: "image", url: LINK, thumbnail: {}, image: {url: "https://i.example/full.png"}},
		{type: "image", url: LINK, thumbnail: thumb({proxy_url: "https://cdn.example/p.png"})},
		{type: "image", url: LINK},
	];
	for (const json of cases) {
		const e = embed(json);
		const el = e.generateHTML();
		const drawn = el.matches(".mediaGate") ? el : el.querySelector("video, img, .mediaGate");
		expect(e.replacesLinkText(LINK), JSON.stringify(json)).toBe(drawn !== null);
	}
});

it("an image whose proxy url is empty loads its own url", async () => {
	const host = document.createElement("div");
	host.append(
		embed({
			type: "image",
			url: LINK,
			thumbnail: {proxy_url: "", url: "https://i.example/a.png", width: 10, height: 10},
		}).generateHTML(),
	);
	// Foreign host waits for Load, then loads its own url.
	expect(host.querySelector("img")).toBeNull();
	host.querySelector<HTMLButtonElement>(".mediaGate button")!.click();
	const img = host.querySelector("img");
	await vi.waitFor(() => expect(img?.src).toBe("https://i.example/a.png"));
});

it("'Play GIFs: never' leaves the still", () => {
	const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
	const video = document.createElement("video");

	applyGifPlayback(video, "never");
	video.dispatchEvent(new Event("mouseenter"));
	video.dispatchEvent(new FocusEvent("focus"));

	expect(video.autoplay).toBe(false);
	expect(play).not.toHaveBeenCalled();
});

function stubAuthor(id: string, username: string) {
	return {
		id,
		username,
		name: username,
		relationshipType: 0,
		buildpfp: () => document.createElement("div"),
		bind: () => {},
		subName: () => {},
		getpfpsrc: () => "",
		getCustomBadges: async () => [],
		userupdate: () => {},
		members: new Map(),
	};
}

function setupMessageChannel() {
	const {channel, localuser} = dmMessage();
	(channel as any).name = "general";
	(channel as any).infinite = {snapBottom: () => () => {}, focus: () => {}};
	(channel as any).messages = new Map();
	(channel as any).idToPrev = new Map();
	(channel as any).idToNext = new Map();
	(channel as any).getmessage = async () => null;
	(channel as any).focus = () => {};
	(channel.info as any).cdn = "https://cdn.example";
	(localuser as any).info = {...((localuser as any).info ?? {}), cdn: "https://cdn.example"};
	const me = stubAuthor("me", "Me");
	const author = stubAuthor("author-1", "Sender");
	(localuser as any).user = me;
	(localuser as any).userMap = new Map([
		[me.id, me],
		[author.id, author],
	]);
	(localuser as any).refreshURL = async (u: string) => u;
	(localuser as any).favorites = {hasGif: () => false, emojiReactFreq: () => []};
	localuser.channelids.set(channel.id, channel as never);
	(channel.guild as any).roleids = new Map();
	(channel.guild as any).member = null;
	(channel.guild as any).properties = {name: "Test Guild"};
	(channel.guild as any).cachedContextCommands = () => [];
	(channel.guild as any).goToThread = () => {};
	(channel as any).hasPermission = () => false;
	(channel as any).canMessage = true;
	(channel as any).lastmessageid = "0";
	return channel;
}

function renderMessage(overrides: Record<string, unknown>) {
	const channel = setupMessageChannel();
	const json = {
		id: "msg-gif-1",
		type: 0,
		content: LINK,
		timestamp: "2026-12-06T12:00:00+00:00",
		edited_timestamp: null,
		author: {id: "author-1", username: "Sender"},
		attachments: [],
		embeds: [],
		stickers: [],
		reactions: [],
		flags: 0,
		pinned: false,
		tts: false,
		mention_everyone: false,
		mentions: [],
		channel_id: channel.id,
		guild_id: "@me",
		...overrides,
	};
	const msg = new Message(json as never, channel as never);
	const div = document.createElement("div");
	msg.div = div;
	msg.generateMessage(undefined, false, div);
	return {msg, div};
}

it("a GIF whose video fails at the network falls back to its still", async () => {
	vi.spyOn(Embed, "gifPlaybackMode").mockResolvedValue("never");
	const html = embed(gifv).generateHTML();
	const video = html.querySelector("video")!;
	expect(video).not.toBeNull();

	video.dispatchEvent(new Event("error"));

	expect(html.querySelector("video")).toBeNull();
	const img = html.querySelector("img");
	expect(img).not.toBeNull();
	await vi.waitFor(() => expect(img?.src).toBe("https://cdn.example/proxy/cat.png"));
});

it("a GIF without a still whose video fails shows a safe link instead of an empty box", () => {
	vi.spyOn(Embed, "gifPlaybackMode").mockResolvedValue("never");
	const html = embed({...gifv, thumbnail: undefined}).generateHTML();
	const video = html.querySelector("video")!;

	video.dispatchEvent(new Event("error"));

	expect(html.querySelector("video")).toBeNull();
	const link = html.querySelector("a");
	expect(link).not.toBeNull();
	expect(link?.textContent).toBe(LINK);
	expect(link?.rel).toBe("noopener noreferrer");
});

it("a GIF without a still and with a non-http embed url never renders an unsafe fallback link", () => {
	vi.spyOn(Embed, "gifPlaybackMode").mockResolvedValue("never");
	const html = embed({
		...gifv,
		url: "javascript:alert(1)",
		thumbnail: undefined,
	}).generateHTML();

	html.querySelector("video")!.dispatchEvent(new Event("error"));

	expect(html.querySelector("video")).toBeNull();
	expect(html.querySelector("a")).toBeNull();
});

it("a GIF whose video fails before playback settings resolve does not play the removed video", async () => {
	let resolveMode!: (mode: string) => void;
	vi.spyOn(Embed, "gifPlaybackMode").mockReturnValue(
		new Promise<string>((r) => {
			resolveMode = r;
		}),
	);
	const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
	const html = embed({...gifv, thumbnail: undefined}).generateHTML();

	html.querySelector("video")!.dispatchEvent(new Event("error"));
	resolveMode("always");
	await Promise.resolve();
	await Promise.resolve();

	expect(play).not.toHaveBeenCalled();
});

it("a link-only GIF message restores its hidden link text (and keeps flexttb) when the video fails without a still", () => {
	vi.spyOn(Embed, "gifPlaybackMode").mockResolvedValue("never");
	const {div} = renderMessage({
		content: LINK,
		edited_timestamp: "2026-12-06T12:05:00+00:00",
		embeds: [{...gifv, thumbnail: undefined}],
	});

	// While the video is shown, the link text is hidden and messagedwrap still carries flexttb.
	const video = div.querySelector("video")!;
	expect(video).not.toBeNull();
	expect(div.querySelector("a")).toBeNull();
	const messagedwrap = div.querySelector(".commentrow > div:not(.userwrap)");
	expect(messagedwrap?.classList.contains("flexttb")).toBe(true);

	video.dispatchEvent(new Event("error"));

	expect(div.querySelector("video")).toBeNull();
	expect(messagedwrap?.querySelector("a")).not.toBeNull();
	expect(messagedwrap?.textContent).toContain(LINK);
});

it("a continuation (non-combine) edited link-only GIF message restores its (edited) badge when the video fails", () => {
	vi.spyOn(Embed, "gifPlaybackMode").mockResolvedValue("never");
	const channel = setupMessageChannel();
	const base = {
		type: 0,
		author: {id: "author-1", username: "Sender"},
		attachments: [],
		embeds: [],
		stickers: [],
		reactions: [],
		flags: 0,
		pinned: false,
		tts: false,
		mention_everyone: false,
		mentions: [],
		channel_id: channel.id,
		guild_id: "@me",
	};
	const prev = new Message(
		{...base, id: "msg-prev", content: "earlier", timestamp: "2026-12-06T12:00:00+00:00"} as never,
		channel as never,
	);
	const msg = new Message(
		{
			...base,
			id: "msg-cont",
			content: LINK,
			timestamp: "2026-12-06T12:01:00+00:00",
			edited_timestamp: "2026-12-06T12:05:00+00:00",
			embeds: [{...gifv, thumbnail: undefined}],
		} as never,
		channel as never,
	);
	const div = document.createElement("div");
	msg.div = div;
	msg.generateMessage(prev, false, div);

	expect(div.querySelector(".userwrap")).toBeNull();
	expect(div.querySelector(".timestamp")).toBeNull();

	div.querySelector("video")!.dispatchEvent(new Event("error"));

	expect(div.querySelector("video")).toBeNull();
	expect(div.textContent).toContain(LINK);
	expect(div.querySelector(".timestamp")?.textContent).toBe(I18n.message.edited());
});

it("a link-only GIF message with a still swaps to the still on video error and restores text if the still also fails", async () => {
	vi.spyOn(Embed, "gifPlaybackMode").mockResolvedValue("never");
	const {div} = renderMessage({
		content: LINK,
		embeds: [gifv],
	});

	div.querySelector("video")!.dispatchEvent(new Event("error"));

	expect(div.querySelector("video")).toBeNull();
	const img = div.querySelector("img")!;
	expect(img).not.toBeNull();
	// Still displayed -> link text remains hidden.
	expect(div.querySelector("a")).toBeNull();

	img.dispatchEvent(new Event("error"));

	expect(div.querySelector("img")).toBeNull();
	expect(div.textContent).toContain(LINK);
});

it("a GIF message with surrounding text removes the failed video without duplicating the link", () => {
	vi.spyOn(Embed, "gifPlaybackMode").mockResolvedValue("never");
	const {div} = renderMessage({
		content: `look at this ${LINK}`,
		embeds: [{...gifv, thumbnail: undefined}],
	});

	const linksBefore = div.querySelectorAll("a").length;
	expect(linksBefore).toBe(1);

	div.querySelector("video")!.dispatchEvent(new Event("error"));

	expect(div.querySelector("video")).toBeNull();
	expect(div.querySelectorAll("a").length).toBe(1);
});

it("a forwarded link-only GIF message restores its hidden snapshot text when the video fails without a still", () => {
	vi.spyOn(Embed, "gifPlaybackMode").mockResolvedValue("never");
	const {div} = renderMessage({
		content: "",
		message_reference: {message_id: "1000000000000001", channel_id: "dm-1", type: 1},
		message_snapshots: [
			{
				message: {
					content: LINK,
					type: 0,
					timestamp: "2026-12-06T12:00:00+00:00",
					attachments: [],
					embeds: [{...gifv, thumbnail: undefined}],
				},
			},
		],
	});

	const video = div.querySelector(".forwardBody video")!;
	expect(video).not.toBeNull();
	expect(div.querySelector(".forwardBody a")).toBeNull();

	video.dispatchEvent(new Event("error"));

	expect(div.querySelector(".forwardBody video")).toBeNull();
	expect(div.querySelector(".forwardBody")?.textContent).toContain(LINK);
});

it("a bot message with empty text and a broken gifv without a still falls back to a safe link", () => {
	vi.spyOn(Embed, "gifPlaybackMode").mockResolvedValue("never");
	const {div} = renderMessage({
		content: "",
		embeds: [{...gifv, thumbnail: undefined}],
	});

	div.querySelector("video")!.dispatchEvent(new Event("error"));

	expect(div.querySelector("video")).toBeNull();
	const link = div.querySelector("a");
	expect(link).not.toBeNull();
	expect(link?.textContent).toBe(LINK);
	expect(link?.rel).toBe("noopener noreferrer");
});

it("a GIF embed without a video whose still fails at the network restores the hidden link text", () => {
	const {div} = renderMessage({
		content: LINK,
		embeds: [{...gifv, video: undefined}],
	});

	const img = div.querySelector("img")!;
	expect(img).not.toBeNull();
	expect(div.querySelector("a")).toBeNull();

	img.dispatchEvent(new Event("error"));

	expect(div.querySelector("img")).toBeNull();
	expect(div.textContent).toContain(LINK);
});

it("a forward snapshot with undefined embeds renders without throwing", () => {
	const {msg} = renderMessage({
		content: "",
		message_reference: {message_id: "1000000000000001", channel_id: "dm-1", type: 1},
		message_snapshots: [
			{
				message: {
					content: "forwarded text",
					type: 0,
					timestamp: "2026-12-06T12:00:00+00:00",
					attachments: [],
					embeds: [],
				},
			},
		],
	});
	// Simulate an externally shaped snapshot with embeds omitted.
	(msg.forwardSnapshot as any).embeds = undefined;
	const div = document.createElement("div");
	msg.div = div;
	expect(() => msg.generateMessage(undefined, false, div)).not.toThrow();
	expect(div.querySelector(".forwardBody")?.textContent).toContain("forwarded text");
});

it("DEFAULT_ANIMATE_GIFS matches UserPreferences' default", () => {
	expect(DEFAULT_ANIMATE_GIFS).toBe(new UserPreferences().animateGifs);
});

it("a GIF message whose visible text does not contain the URL still falls back to a safe link", () => {
	vi.spyOn(Embed, "gifPlaybackMode").mockResolvedValue("never");
	const {div} = renderMessage({
		content: "here you go",
		embeds: [{...gifv, thumbnail: undefined}],
	});

	div.querySelector("video")!.dispatchEvent(new Event("error"));

	expect(div.querySelector("video")).toBeNull();
	expect(div.textContent).toContain("here you go");
	const link = div.querySelector("a");
	expect(link).not.toBeNull();
	expect(link?.textContent).toBe(LINK);
	expect(link?.rel).toBe("noopener noreferrer");
});

it("a forwarded edited link-only GIF message restores its (edited) badge when the video fails", () => {
	vi.spyOn(Embed, "gifPlaybackMode").mockResolvedValue("never");
	const {div} = renderMessage({
		content: "",
		message_reference: {message_id: "1000000000000001", channel_id: "dm-1", type: 1},
		message_snapshots: [
			{
				message: {
					content: LINK,
					type: 0,
					timestamp: "2026-12-06T12:00:00+00:00",
					edited_timestamp: "2026-12-06T12:05:00+00:00",
					attachments: [],
					embeds: [{...gifv, thumbnail: undefined}],
				},
			},
		],
	});

	div.querySelector(".forwardBody video")!.dispatchEvent(new Event("error"));

	expect(div.querySelector(".forwardBody")?.textContent).toContain(LINK);
	expect(div.querySelector(".forwardBody .timestamp")?.textContent).toBe(I18n.message.edited());
});

it("a rich embed with color: null or out-of-range color uses the default side bar instead of throwing", () => {
	for (const color of [null, -1, 1.5, NaN, 0x1000000]) {
		const html = embed({type: "rich", title: "Hello", color}).generateHTML();
		expect(html.style.backgroundColor).toBe("var(--embed-bg-side)");
		expect(html.textContent).toContain("Hello");
	}
});

it("a link embed thumbnail falls back to its original url if refresh fails or returns a non-http url", async () => {
	const rejecting = vi.fn(async () => {
		throw new Error("cdn missing");
	});
	const html1 = new Embed(
		{
			type: "link",
			url: "https://site.example/page",
			title: "Example",
			thumbnail: {url: "https://site.example/thumb.png"},
		} as unknown as Args[0],
		{
			channel: {
				guild: {localuser: {refreshIfNeeded: rejecting, info: {cdn: "https://site.example"}}},
			},
		} as unknown as Args[1],
	).generateHTML();
	await vi.waitFor(() =>
		expect(html1.querySelector<HTMLImageElement>("img")?.src).toBe(
			"https://site.example/thumb.png",
		),
	);

	const hostile = vi.fn(async () => "javascript:alert(1)");
	const html2 = new Embed(
		{
			type: "link",
			url: "https://site.example/page",
			title: "Example",
			thumbnail: {url: "https://site.example/thumb2.png"},
		} as unknown as Args[0],
		{
			channel: {
				guild: {localuser: {refreshIfNeeded: hostile, info: {cdn: "https://site.example"}}},
			},
		} as unknown as Args[1],
	).generateHTML();
	await vi.waitFor(() =>
		expect(html2.querySelector<HTMLImageElement>("img")?.src).toBe(
			"https://site.example/thumb2.png",
		),
	);
});

it("a throwing embed that stood in for link-only text restores the hidden link text", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const channel = setupMessageChannel();
	const msg = new Message(
		{
			id: "msg-bad-link-embed",
			type: 0,
			content: LINK,
			timestamp: "2026-12-06T12:00:00+00:00",
			edited_timestamp: null,
			author: {id: "author-1", username: "Sender"},
			attachments: [],
			embeds: [gifv],
			stickers: [],
			reactions: [],
			flags: 0,
			pinned: false,
			tts: false,
			mention_everyone: false,
			mentions: [],
			channel_id: channel.id,
			guild_id: "@me",
		} as never,
		channel as never,
	);
	vi.spyOn(msg.embeds[0], "generateHTML").mockImplementation(() => {
		throw new TypeError("boom");
	});
	const div = document.createElement("div");
	msg.div = div;

	expect(() => msg.generateMessage(undefined, false, div)).not.toThrow();
	expect(div.textContent).toContain(LINK);
});

it("a link embed thumbnail without proxy_url refreshes and loads its url", async () => {
	const refreshIfNeeded = vi.fn(async (url: string) => url + "?refreshed=1");
	const owner = {
		channel: {guild: {localuser: {refreshIfNeeded, info: {cdn: "https://site.example"}}}},
	};
	const html = new Embed(
		{
			type: "link",
			url: "https://site.example/page",
			title: "Example",
			thumbnail: {url: "https://site.example/thumb.png"},
		} as unknown as Args[0],
		owner as unknown as Args[1],
	).generateHTML();

	const img = html.querySelector<HTMLImageElement>("img");
	expect(img).not.toBeNull();
	expect(refreshIfNeeded).toHaveBeenCalledWith("https://site.example/thumb.png");
	await vi.waitFor(() => expect(img?.src).toBe("https://site.example/thumb.png?refreshed=1"));
});

it("an article embed with an empty thumbnail object renders no broken img", () => {
	const html = embed({
		type: "article",
		url: "https://site.example/post",
		title: "Post",
		thumbnail: {},
	}).generateHTML();

	expect(html.querySelector("img")).toBeNull();
});

it("a throwing embed does not drop the message text or sibling embeds", () => {
	vi.spyOn(console, "error").mockImplementation(() => {});
	const channel = setupMessageChannel();
	const msg = new Message(
		{
			id: "msg-bad-embed",
			type: 0,
			content: "still here",
			timestamp: "2026-12-06T12:00:00+00:00",
			edited_timestamp: null,
			author: {id: "author-1", username: "Sender"},
			attachments: [],
			embeds: [
				{type: "rich", title: "broken"},
				{type: "rich", title: "good sibling"},
			],
			stickers: [],
			reactions: [],
			flags: 0,
			pinned: false,
			tts: false,
			mention_everyone: false,
			mentions: [],
			channel_id: channel.id,
			guild_id: "@me",
		} as never,
		channel as never,
	);
	vi.spyOn(msg.embeds[0], "generateHTML").mockImplementation(() => {
		throw new TypeError("boom");
	});
	const div = document.createElement("div");
	msg.div = div;

	expect(() => msg.generateMessage(undefined, false, div)).not.toThrow();
	expect(div.textContent).toContain("still here");
	expect(div.textContent).toContain("good sibling");
});

function stubReducedMotion(matches: boolean) {
	const orig = window.matchMedia.bind(window);
	return vi.spyOn(window, "matchMedia").mockImplementation((query: string) => {
		if (query === "(prefers-reduced-motion: reduce)") {
			return {
				matches,
				media: query,
				onchange: null,
				addEventListener: () => {},
				removeEventListener: () => {},
				addListener: () => {},
				removeListener: () => {},
				dispatchEvent: () => false,
			} as MediaQueryList;
		}
		return orig(query);
	});
}

it("OS prefers-reduced-motion makes 'Play GIFs: always' behave as 'on hover' for gifv videos", () => {
	stubReducedMotion(true);
	const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
	const pause = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
	const video = document.createElement("video");

	applyGifPlayback(video, "always");

	expect(video.autoplay).toBe(false);
	expect(play).not.toHaveBeenCalled();
	expect(video.tabIndex).toBe(0);

	video.dispatchEvent(new Event("mouseenter"));
	expect(play).toHaveBeenCalledTimes(1);
	video.dispatchEvent(new Event("mouseleave"));
	expect(pause).toHaveBeenCalledTimes(1);

	video.dispatchEvent(new FocusEvent("focus"));
	expect(play).toHaveBeenCalledTimes(2);
	video.dispatchEvent(new FocusEvent("blur"));
	expect(pause).toHaveBeenCalledTimes(2);
});

it("an autoplaying gifv in 'always' mode renders an accessible per-GIF pause/play toggle button", async () => {
	stubReducedMotion(false);
	const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
	const pause = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
	vi.spyOn(Embed, "gifPlaybackMode").mockResolvedValue("always");

	const div = embed(gifv).generateHTML();
	const video = div.querySelector("video")!;
	// Flush Embed.gifPlaybackMode() microtasks before the fake cdn.example URL errors over the network.
	await Promise.resolve();
	await Promise.resolve();
	const btn = div.querySelector<HTMLButtonElement>("button.gifPauseBtn")!;
	expect(btn).not.toBeNull();

	expect(btn.type).toBe("button");
	expect(btn.hasAttribute("aria-pressed")).toBe(false);
	expect(video.classList.contains("gifvClickable")).toBe(true);
	const pauseLabel = btn.getAttribute("aria-label");
	expect(pauseLabel).toBe(I18n.media.pauseGif());

	btn.click();
	expect(pause).toHaveBeenCalledTimes(1);
	expect(video.autoplay).toBe(false);
	expect(btn.getAttribute("aria-label")).toBe(I18n.media.playGif());

	const playsBefore = play.mock.calls.length;
	btn.click();
	expect(play.mock.calls.length).toBeGreaterThan(playsBefore);
	expect(btn.getAttribute("aria-label")).toBe(pauseLabel);
});

it("gifv does not render a pause button in 'hover', 'never', or reduced-motion 'always' modes", async () => {
	vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
	stubReducedMotion(false);
	for (const mode of ["hover", "never"] as const) {
		vi.spyOn(Embed, "gifPlaybackMode").mockResolvedValue(mode);
		const div = embed(gifv).generateHTML();
		await Promise.resolve();
		await Promise.resolve();
		expect(div.querySelector("button.gifPauseBtn"), `mode=${mode}`).toBeNull();
	}

	stubReducedMotion(true);
	vi.spyOn(Embed, "gifPlaybackMode").mockResolvedValue("always");
	const reduced = embed(gifv).generateHTML();
	await vi.waitFor(() => expect(reduced.querySelector("video")?.tabIndex).toBe(0));
	expect(reduced.querySelector("button.gifPauseBtn")).toBeNull();
});

it("offscreen gifv videos pause via IntersectionObserver and stay paused if the user paused them", async () => {
	stubReducedMotion(false);
	const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
	const pause = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
	vi.spyOn(Embed, "gifPlaybackMode").mockResolvedValue("always");

	let ioCallback: IntersectionObserverCallback | undefined;
	const unobserve = vi.fn();
	const observe = vi.fn();
	const OrigIO = window.IntersectionObserver;
	vi.stubGlobal(
		"IntersectionObserver",
		class {
			constructor(cb: IntersectionObserverCallback) {
				ioCallback = cb;
			}
			observe = observe;
			disconnect = vi.fn();
			unobserve = unobserve;
			takeRecords = () => [];
			root = null;
			rootMargin = "";
			thresholds = [0];
		},
	);

	const div = embed(gifv).generateHTML();
	document.body.append(div);
	try {
		const video = div.querySelector("video")!;
		// Flush Embed.gifPlaybackMode() microtasks before the fake cdn.example URL errors over the network.
		await Promise.resolve();
		await Promise.resolve();
		const btn = div.querySelector<HTMLButtonElement>("button.gifPauseBtn")!;
		expect(btn).not.toBeNull();
		expect(observe).toHaveBeenCalledWith(video);

		// Scrolling off-screen pauses decoding and disables autoplay until back in view.
		ioCallback?.(
			[{target: video, isIntersecting: false} as unknown as IntersectionObserverEntry],
			{} as IntersectionObserver,
		);
		expect(pause).toHaveBeenCalledTimes(1);
		expect(video.autoplay).toBe(false);

		// Scrolling back into view resumes.
		const playsBefore = play.mock.calls.length;
		ioCallback?.(
			[{target: video, isIntersecting: true} as unknown as IntersectionObserverEntry],
			{} as IntersectionObserver,
		);
		expect(play.mock.calls.length).toBeGreaterThan(playsBefore);
		expect(video.autoplay).toBe(true);

		// User explicitly pauses -> scrolling out and back in must NOT unpause.
		btn.click();
		const playsAfterPause = play.mock.calls.length;
		ioCallback?.(
			[{target: video, isIntersecting: false} as unknown as IntersectionObserverEntry],
			{} as IntersectionObserver,
		);
		ioCallback?.(
			[{target: video, isIntersecting: true} as unknown as IntersectionObserverEntry],
			{} as IntersectionObserver,
		);
		expect(play.mock.calls.length).toBe(playsAfterPause);

		// Video error cleans up the observer and removes the pause button.
		video.dispatchEvent(new Event("error"));
		expect(unobserve).toHaveBeenCalledWith(video);
		expect(div.querySelector("button.gifPauseBtn")).toBeNull();
	} finally {
		div.remove();
		vi.stubGlobal("IntersectionObserver", OrigIO);
	}
});

it("applyGifPlayback cleanup() removes hover listeners and stops playback", () => {
	stubReducedMotion(false);
	const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
	const pause = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
	const video = document.createElement("video");

	const handle = applyGifPlayback(video, "hover");
	video.dispatchEvent(new Event("mouseenter"));
	expect(play).toHaveBeenCalledTimes(1);

	handle.cleanup();
	expect(pause).toHaveBeenCalledTimes(1);
	video.dispatchEvent(new Event("mouseenter"));
	video.dispatchEvent(new FocusEvent("focus"));
	expect(play).toHaveBeenCalledTimes(1);
});

it("detached-at-observe IO entries sync autoplay off without unobserving until mounted then removed (PR #315(1))", () => {
	stubReducedMotion(false);
	const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
	const pause = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});

	let ioCallback: IntersectionObserverCallback | undefined;
	const unobserve = vi.fn();
	const observe = vi.fn();
	const OrigIO = window.IntersectionObserver;
	vi.stubGlobal(
		"IntersectionObserver",
		class {
			constructor(cb: IntersectionObserverCallback) {
				ioCallback = cb;
			}
			observe = observe;
			disconnect = vi.fn();
			unobserve = unobserve;
			takeRecords = () => [];
			root = null;
			rootMargin = "";
			thresholds = [0];
		},
	);

	const video = document.createElement("video");
	try {
		applyGifPlayback(video, "always");
		expect(observe).toHaveBeenCalledWith(video);

		// Initial IO entry fires while video is still detached (e.g. history prepend).
		ioCallback?.(
			[{target: video, isIntersecting: false} as unknown as IntersectionObserverEntry],
			{} as IntersectionObserver,
		);
		expect(video.autoplay).toBe(false);
		expect(pause).toHaveBeenCalledTimes(1);
		expect(unobserve).not.toHaveBeenCalled();

		// Mounting and scrolling into view resumes playback.
		document.body.append(video);
		const playsBefore = play.mock.calls.length;
		ioCallback?.(
			[{target: video, isIntersecting: true} as unknown as IntersectionObserverEntry],
			{} as IntersectionObserver,
		);
		expect(video.autoplay).toBe(true);
		expect(play.mock.calls.length).toBeGreaterThan(playsBefore);

		// Once connected and then removed, teardown unobserves and pauses.
		video.remove();
		ioCallback?.(
			[{target: video, isIntersecting: false} as unknown as IntersectionObserverEntry],
			{} as IntersectionObserver,
		);
		expect(unobserve).toHaveBeenCalledWith(video);
		expect(video.autoplay).toBe(false);
	} finally {
		video.remove();
		vi.stubGlobal("IntersectionObserver", OrigIO);
	}
});

it("message teardown and re-render unobserve already-offscreen gifv videos immediately (PR #315(2))", async () => {
	stubReducedMotion(false);
	vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
	vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
	vi.spyOn(Embed, "gifPlaybackMode").mockResolvedValue("always");

	let ioCallback: IntersectionObserverCallback | undefined;
	const unobserve = vi.fn();
	const observe = vi.fn();
	const OrigIO = window.IntersectionObserver;
	vi.stubGlobal(
		"IntersectionObserver",
		class {
			constructor(cb: IntersectionObserverCallback) {
				ioCallback = cb;
			}
			observe = observe;
			disconnect = vi.fn();
			unobserve = unobserve;
			takeRecords = () => [];
			root = null;
			rootMargin = "";
			thresholds = [0];
		},
	);

	const mounted: HTMLElement[] = [];
	try {
		const {msg, div} = renderMessage({content: LINK, embeds: [gifv]});
		document.body.append(div);
		mounted.push(div);
		const video = div.querySelector("video")!;
		// Flush Embed.gifPlaybackMode() microtasks before the fake cdn.example URL errors over the network.
		await Promise.resolve();
		await Promise.resolve();
		expect(observe).toHaveBeenCalledWith(video);

		// Scroll offscreen first: removing an already-offscreen video fires no IO callback.
		ioCallback?.(
			[{target: video, isIntersecting: false} as unknown as IntersectionObserverEntry],
			{} as IntersectionObserver,
		);
		expect(unobserve).not.toHaveBeenCalled();

		// Message.deleteDiv() must unobserve eagerly without waiting for an IO callback, and a late
		// video error after teardown must not swap the torn-down embed back into DOM.
		msg.deleteDiv();
		expect(unobserve).toHaveBeenCalledWith(video);
		expect(video.autoplay).toBe(false);
		video.dispatchEvent(new Event("error"));
		expect(div.querySelector("img")).toBeNull();

		// Message.generateMessage() rebuilding into an existing div must unobserve the replaced video.
		unobserve.mockClear();
		observe.mockClear();
		const {msg: msg2, div: div2} = renderMessage({content: LINK, embeds: [gifv]});
		document.body.append(div2);
		mounted.push(div2);
		const video2 = div2.querySelector("video")!;
		await Promise.resolve();
		await Promise.resolve();
		expect(observe).toHaveBeenCalledWith(video2);

		msg2.embeds = [];
		msg2.generateMessage(undefined, false, div2);
		expect(unobserve).toHaveBeenCalledWith(video2);

		// Teardown before Embed.gifPlaybackMode() resolves cancels playback wiring so observe never fires.
		unobserve.mockClear();
		observe.mockClear();
		let resolveMode!: (mode: string) => void;
		vi.spyOn(Embed, "gifPlaybackMode").mockImplementation(
			() =>
				new Promise<string>((resolve) => {
					resolveMode = resolve;
				}),
		);
		const {msg: msg3, div: div3} = renderMessage({content: LINK, embeds: [gifv]});
		document.body.append(div3);
		mounted.push(div3);
		msg3.deleteDiv();
		resolveMode("always");
		await Promise.resolve();
		await Promise.resolve();
		expect(observe).not.toHaveBeenCalled();
	} finally {
		for (const el of mounted) el.remove();
		vi.stubGlobal("IntersectionObserver", OrigIO);
	}
});

it("focusable animated embed image has role=button and opens ImagesDisplay on Enter and Space (PR #315(3))", async () => {
	stubReducedMotion(false);
	const {animatePrefs} = await import("./utils/gifPlayback");
	const {ImagesDisplay} = await import("./disimg");
	vi.spyOn(animatePrefs, "getMode").mockResolvedValue("hover");
	const show = vi.spyOn(ImagesDisplay.prototype, "show").mockImplementation(() => {});

	const owner = {
		localuser: {favorites: {hasGif: () => false}},
		channel: {
			guild: {
				localuser: {
					refreshIfNeeded: vi.fn(async (url: string) => url),
					info: {cdn: "https://media.example"},
				},
			},
		},
	};
	const div = new Embed(
		{
			type: "image",
			url: LINK,
			image: {url: "https://media.example/abc/cat.gif", width: 200, height: 100},
		} as unknown as Args[0],
		owner as unknown as Args[1],
	).generateHTML();
	const img = div.querySelector<HTMLImageElement>("img")!;

	await vi.waitFor(() => expect(img.tabIndex).toBe(0));
	expect(img.getAttribute("role")).toBe("button");
	await vi.waitFor(() => expect(img.getAttribute("aria-label")).toBe(I18n.media.gif()));

	const enterEv = new KeyboardEvent("keydown", {key: "Enter", bubbles: true, cancelable: true});
	img.dispatchEvent(enterEv);
	expect(enterEv.defaultPrevented).toBe(true);
	expect(show).toHaveBeenCalledTimes(1);

	const spaceEv = new KeyboardEvent("keydown", {key: " ", bubbles: true, cancelable: true});
	img.dispatchEvent(spaceEv);
	expect(spaceEv.defaultPrevented).toBe(true);
	expect(show).toHaveBeenCalledTimes(2);
});
