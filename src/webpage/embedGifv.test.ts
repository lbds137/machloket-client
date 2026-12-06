import {afterEach, expect, it, vi} from "vitest";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("./localuser");
const {Embed, applyGifPlayback} = await import("./embed");
type Args = ConstructorParameters<typeof Embed>;

afterEach(() => vi.restoreAllMocks());

const LINK = "https://tenor.com/view/cat-dance-123";

function embed(json: object) {
	const refreshIfNeeded = vi.fn(async (url: string) => url);
	const owner = {channel: {guild: {localuser: {refreshIfNeeded}}}};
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
	const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
	vi.spyOn(Embed, "gifPlaybackMode").mockResolvedValue("always");
	const always = embed(gifv).generateHTML().querySelector("video");
	await vi.waitFor(() => expect(always?.autoplay).toBe(true));
	expect(play).toHaveBeenCalled();

	vi.spyOn(Embed, "gifPlaybackMode").mockResolvedValue("hover");
	const hover = embed(gifv).generateHTML().querySelector("video");
	await vi.waitFor(() => expect(hover?.tabIndex).toBe(0));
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
	const owner = {localuser: {favorites}, channel: {guild: {localuser: {refreshIfNeeded}}}};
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
	const video = embed({
		...gifv,
		video: {
			proxy_url: "javascript:alert(1)",
			url: "https://media.tenor.com/a.mp4",
			width: -10,
			height: 5,
		},
		thumbnail: {...gifv.thumbnail, proxy_url: "data:image/png;base64,AAAA"},
	})
		.generateHTML()
		.querySelector("video");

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
		const drawn = e.generateHTML().querySelector("video, img");
		expect(e.replacesLinkText(LINK), JSON.stringify(json)).toBe(drawn !== null);
	}
});

it("an image whose proxy url is empty loads its own url", async () => {
	const img = embed({
		type: "image",
		url: LINK,
		thumbnail: {proxy_url: "", url: "https://i.example/a.png", width: 10, height: 10},
	})
		.generateHTML()
		.querySelector("img");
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
