import {describe, expect, it, vi} from "vitest";
import type {component} from "./jsontypes";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("./localuser");
const {Embed} = await import("./embed");
const {File} = await import("./file");
const {MediaPlayer} = await import("./media");
const {dmMessage} = await import("./test/interactionFixture");
const {Components} = await import("./interactions/compontents");
const {MessageComponentType} = await import("./jsontypes");
const {I18n} = await import("./i18n");
const {isOwnMedia} = await import("./utils/mediaGate");
await I18n.done;
type Args = ConstructorParameters<typeof Embed>;

// The account's own server: its CDN and its API sit on different hosts here, as they may.
const HOSTS = {cdn: "https://cdn.own.test", api: "https://api.own.test/api/v9"};
const FOREIGN = "https://tracker.example/pixel.png";

function embed(json: object) {
	const refreshIfNeeded = vi.fn(async (url: string) => url);
	const owner = {channel: {guild: {localuser: {refreshIfNeeded, info: HOSTS}}}};
	return new Embed(json as unknown as Args[0], owner as unknown as Args[1]).generateHTML();
}

/** Every address the rendered tree would request on its own: img/source/video src and srcset. */
function requested(root: HTMLElement) {
	const out: string[] = [];
	for (const el of root.querySelectorAll<HTMLElement>("img, source, video, audio, iframe")) {
		const src = el.getAttribute("src");
		if (src) out.push(new URL(src, location.href).href);
	}
	// The other ways a tree fetches on its own; none of the gated paths use them, so any is a leak.
	const other = root.querySelectorAll("[srcset], [poster], [style*='url(']").length;
	if (other) out.push(`${other} srcset/poster/style url(s)`);
	return out;
}

const gate = (root: HTMLElement) =>
	root.matches(".mediaGate") ? root : root.querySelector<HTMLElement>(".mediaGate");
const loadButton = (root: HTMLElement) => gate(root)?.querySelector("button") ?? null;
const settle = () => new Promise((r) => setTimeout(r, 0));

describe("which addresses count as the account's own media", () => {
	it.each([
		["the CDN", "https://cdn.own.test/attachments/1/2/a.png"],
		[
			"the API host (the server's image proxy)",
			"https://api.own.test/imageproxy/sig/0x0/x.example/a.png",
		],
		["this client's own origin", new URL("/logo.svg", location.href).href],
		["the CDN in capitals", "https://CDN.OWN.TEST/a.png"],
		["the CDN with its default port spelled out", "https://cdn.own.test:443/a.png"],
		["a blob: (nothing leaves the device)", "blob:" + location.origin + "/abc"],
		["a data: URL", "data:image/png;base64,AAAA"],
	])("%s is own", (_name, url) => {
		expect(isOwnMedia(url, HOSTS)).toBe(true);
	});

	it.each([
		["another host", FOREIGN],
		["a sibling subdomain of the CDN", "https://evil.own.test/a.png"],
		["the CDN's name as a prefix of another host", "https://cdn.own.test.evil.example/a.png"],
		["the CDN host on another port", "https://cdn.own.test:8443/a.png"],
		["a scheme that isn't http(s)", "ftp://cdn.own.test/a.png"],
		// The same host in plain text is a different origin: what it sends can be read on the way.
		["the CDN's host over plain http", "http://cdn.own.test/a.png"],
		["the CDN's name as the userinfo of another host", "https://cdn.own.test@evil.example/a.png"],
		["the CDN's host with a trailing dot", "https://cdn.own.test./a.png"],
		["a protocol-relative address", "//evil.example/a.png"],
		// The loaders downstream (refreshIfNeeded, refreshURL) parse with no base: a relative
		// address would throw there, so it isn't own media, whatever it would resolve to.
		["a relative path", "/logo.svg"],
		["an empty address", ""],
	])("%s is not own", (_name, url) => {
		expect(isOwnMedia(url, HOSTS)).toBe(false);
	});

	it("without the account's hosts, nothing remote counts as own", () => {
		expect(isOwnMedia("https://cdn.own.test/a.png", undefined)).toBe(false);
		expect(isOwnMedia("blob:" + location.origin + "/abc", undefined)).toBe(true);
	});

	it("a malformed CDN address leaves the API host own and nothing else", () => {
		const hosts = {cdn: "not a url", api: HOSTS.api};
		expect(isOwnMedia("https://api.own.test/x.png", hosts)).toBe(true);
		expect(isOwnMedia("https://cdn.own.test/x.png", hosts)).toBe(false);
	});
});

describe("a rich embed's media from another host", () => {
	it("loads nothing until Load is tapped, naming each host once", async () => {
		const html = embed({
			type: "rich",
			title: "t",
			thumbnail: {url: FOREIGN},
			image: {url: "https://images.example/big.png"},
			author: {name: "a", icon_url: "https://images.example/author.png"},
			footer: {text: "f", icon_url: FOREIGN},
		});
		await settle();

		expect(requested(html)).toEqual([]);
		expect(gate(html)?.textContent).toContain(
			I18n.media.otherHost("tracker.example, images.example"),
		);

		loadButton(html)!.click();
		await vi.waitFor(() => expect(requested(html)).toHaveLength(4));
		expect(gate(html)).toBeNull();
		for (const img of html.querySelectorAll("img")) expect(img.hidden).toBe(false);
	});

	it("a bot's proxy_url on another host doesn't make it own", async () => {
		const html = embed({
			type: "rich",
			image: {url: FOREIGN, proxy_url: "https://proxy.example/" + FOREIGN},
		});
		await settle();

		expect(requested(html)).toEqual([]);
		expect(gate(html)?.textContent).toContain(I18n.media.otherHost("proxy.example"));
	});

	it("the server's proxy copy on its CDN loads straight away, with no placeholder", async () => {
		const html = embed({
			type: "rich",
			image: {url: FOREIGN, proxy_url: "https://cdn.own.test/external/x.png"},
			thumbnail: {url: FOREIGN, proxy_url: "https://api.own.test/imageproxy/s/0x0/t.png"},
		});

		await vi.waitFor(() =>
			expect(requested(html).sort()).toEqual([
				"https://api.own.test/imageproxy/s/0x0/t.png",
				"https://cdn.own.test/external/x.png",
			]),
		);
		expect(gate(html)).toBeNull();
	});
});

describe("other embed kinds", () => {
	it("an image embed from another host shows the placeholder, then the picture on Load", async () => {
		const slot = document.createElement("div");
		slot.append(embed({type: "image", image: {url: FOREIGN, width: 60, height: 40}}));
		await settle();

		expect(slot.querySelector("img")).toBeNull();
		expect(gate(slot)?.textContent).toContain(I18n.media.otherHost("tracker.example"));

		loadButton(slot)!.click();
		await vi.waitFor(() => expect(requested(slot)).toEqual([FOREIGN]));
		expect(gate(slot)).toBeNull();
	});

	it("a link preview's thumbnail from another host waits for Load", async () => {
		const html = embed({
			type: "link",
			url: "https://site.example/",
			title: "s",
			thumbnail: {url: FOREIGN},
		});
		await settle();

		expect(requested(html)).toEqual([]);
		loadButton(html)!.click();
		await vi.waitFor(() => expect(requested(html)).toEqual([FOREIGN]));
	});

	it("an article's picture from another host waits for Load", async () => {
		const html = embed({
			type: "article",
			url: "https://site.example/",
			title: "s",
			thumbnail: {url: FOREIGN, width: 100, height: 50},
		});
		await settle();

		expect(requested(html)).toEqual([]);
		loadButton(html)!.click();
		await vi.waitFor(() => expect(requested(html)).toEqual([FOREIGN]));
	});
});

describe("attachments and component media", () => {
	const owner = () => ({info: HOSTS, localuser: {refreshURL: async (u: string) => u}});
	const file = (url: string, content_type: string) =>
		new File({id: "1", filename: "x", content_type, size: 1, url} as never, owner() as never);

	it.each([
		["an image", "image/png"],
		["a video", "video/mp4"],
	])("%s from another host waits for Load, then appears", async (_name, type) => {
		const html = file(FOREIGN, type).getHTML();
		await settle();

		expect(requested(html)).toEqual([]);
		expect(gate(html)?.textContent).toContain(I18n.media.otherHost("tracker.example"));
		const slot = document.createElement("div");
		slot.append(html);
		loadButton(slot)!.click();
		await vi.waitFor(() => expect(requested(slot)).toEqual([FOREIGN]));
	});

	it("a sound from another host isn't fetched to read its tags before Load", async () => {
		const identify = vi.spyOn(MediaPlayer, "IdentifyFile");
		try {
			const html = file("https://tracker.example/a.mp3", "audio/mpeg").getHTML();
			await settle();

			expect(identify).not.toHaveBeenCalled();
			expect(gate(html)).not.toBeNull();
		} finally {
			identify.mockRestore();
		}
	});

	it("an attachment on the account's CDN shows at once", async () => {
		const html = file("https://cdn.own.test/attachments/1/2/a.png", "image/png").getHTML();

		expect(gate(html)).toBeNull();
		await vi.waitFor(() =>
			expect(requested(html)).toEqual(["https://cdn.own.test/attachments/1/2/a.png"]),
		);
	});

	it("a bot's media gallery picture from another host waits for Load", async () => {
		const {channel, message} = dmMessage();
		(channel.info as {cdn?: string}).cdn = "http://dm.test/cdn";
		const comp = {
			type: MessageComponentType.MediaGallery,
			items: [{media: {id: "m", url: FOREIGN, content_type: "image/png", width: 10, height: 10}}],
		} as unknown as component;
		const html = new Components([comp], message).components[0].getHTML();
		await settle();

		expect(requested(html)).toEqual([]);
		expect(gate(html)?.textContent).toContain(I18n.media.otherHost("tracker.example"));
	});

	it("a component thumbnail inside a channel-owned component (no message) still knows the account's hosts", async () => {
		const {channel} = dmMessage();
		(channel.info as {cdn?: string}).cdn = "http://dm.test/cdn";
		const comp = {
			type: MessageComponentType.Thumbnail,
			media: {id: "m", url: "http://dm.test/cdn/attachments/1/2/t.png"},
		} as unknown as component;
		const html = new Components([comp], channel as never).components[0].getHTML();

		expect(gate(html)).toBeNull();
		await vi.waitFor(() =>
			expect(requested(html)).toEqual(["http://dm.test/cdn/attachments/1/2/t.png"]),
		);
	});
});

describe("the Load placeholder", () => {
	const owner = () => ({info: HOSTS, localuser: {refreshURL: async (u: string) => u}});
	const foreignFile = () =>
		new File(
			{id: "1", filename: "x", content_type: "image/png", size: 1, url: FOREIGN} as never,
			owner() as never,
		);

	it("ties the button to the text naming the host, for a screen reader", () => {
		const html = foreignFile().getHTML();
		const button = loadButton(html)!;
		const described = button.getAttribute("aria-describedby");

		expect(described).toBeTruthy();
		expect(html.querySelector(`[id="${described}"]`)?.textContent).toBe(
			I18n.media.otherHost("tracker.example"),
		);
	});

	it("keeps Enter and Space on the button to itself", () => {
		const slot = document.createElement("div");
		slot.append(foreignFile().getHTML());
		const reached = vi.fn();
		slot.addEventListener("keydown", reached);

		for (const key of ["Enter", " "]) {
			loadButton(slot)!.dispatchEvent(new KeyboardEvent("keydown", {key, bubbles: true}));
		}
		expect(reached).not.toHaveBeenCalled();
	});

	it("hands keyboard focus to what it loaded instead of dropping it", async () => {
		const slot = document.createElement("div");
		document.body.append(slot);
		try {
			slot.append(foreignFile().getHTML());
			loadButton(slot)!.focus();
			loadButton(slot)!.click();

			expect(document.activeElement).not.toBe(document.body);
			expect(slot.contains(document.activeElement)).toBe(true);
		} finally {
			slot.remove();
		}
	});

	it("keeps the rich embed's focus too, on the first picture it shows", () => {
		const html = embed({type: "rich", image: {url: FOREIGN}});
		document.body.append(html);
		try {
			loadButton(html)!.focus();
			loadButton(html)!.click();

			expect(document.activeElement).toBe(html.querySelector("img.embedImg"));
		} finally {
			html.remove();
		}
	});

	it("an empty proxy_url is no proxy: the placeholder names the original's host", async () => {
		const slot = document.createElement("div");
		slot.append(embed({type: "image", image: {url: FOREIGN, proxy_url: ""}}));
		await settle();

		expect(gate(slot)?.textContent).toContain(I18n.media.otherHost("tracker.example"));
	});

	it("a tap is remembered: the same file drawn again shows its media at once", async () => {
		const file = foreignFile();
		const slot = document.createElement("div");
		slot.append(file.getHTML());
		loadButton(slot)!.click();

		const again = file.getHTML();
		expect(gate(again)).toBeNull();
		await vi.waitFor(() => expect(requested(again)).toEqual([FOREIGN]));
	});

	it("a spoilered picture from another host asks first, then shows its cover over the picture", () => {
		localStorage.setItem("userPreferences", JSON.stringify({spoilerAction: "blur"}));
		const file = new File(
			{
				id: "1",
				filename: "SPOILER_x.png",
				content_type: "image/png",
				size: 1,
				url: FOREIGN,
			} as never,
			owner() as never,
		);
		const slot = document.createElement("div");
		slot.append(file.getHTML());

		expect(slot.querySelector(".fSpoil")).toBeNull();
		loadButton(slot)!.click();
		expect(slot.querySelector(".fSpoil")).not.toBeNull();
	});

	it("a video embed's poster from another host waits for Load", async () => {
		const html = embed({
			type: "video",
			url: "https://www.youtube.com/watch?v=x",
			title: "clip",
			video: {url: "https://www.youtube.com/embed/x"},
			thumbnail: {url: "https://i.ytimg.example/x.jpg", width: 480, height: 360},
		});
		await settle();

		expect(requested(html)).toEqual([]);
		expect(gate(html)?.textContent).toContain(I18n.media.otherHost("i.ytimg.example"));
	});
});

describe("the image viewer", () => {
	it("stepping to a picture from another host shows its Load first; Load shows it", async () => {
		const {ImagesDisplay} = await import("./disimg");
		const owner = {info: HOSTS, localuser: {refreshURL: async (u: string) => u}};
		const own = "https://cdn.own.test/attachments/1/2/own.png";
		const files = [own, FOREIGN].map(
			(url, i) =>
				new File(
					{id: String(i), filename: "x.png", content_type: "image/png", size: 1, url} as never,
					owner as never,
				),
		);
		const viewer = new ImagesDisplay(files, 0);
		viewer.show();
		try {
			const bg = viewer.background!;
			await vi.waitFor(() => expect(requested(bg)).toEqual([own]));

			bg.querySelector<HTMLElement>(".rightArrow")!.click();
			await settle();
			expect(requested(bg)).toEqual([]);
			expect(gate(bg)?.textContent).toContain(I18n.media.otherHost("tracker.example"));

			loadButton(bg)!.click();
			await vi.waitFor(() => expect(requested(bg)).toEqual([FOREIGN]));
			expect(gate(bg)).toBeNull();
			// The viewer's own frame drew it, not a bare swap: one picture, in the zoom wrapper.
			expect(bg.querySelectorAll(".imgfit img")).toHaveLength(1);
		} finally {
			viewer.hide();
		}
	});

	it("the picture the viewer opens on shows at once, even with no account hosts to check", async () => {
		const {ImagesDisplay} = await import("./disimg");
		// A profile picture or embed opened by tapping it: built with no message and no hosts.
		const file = new File(
			{id: "p", filename: "p", content_type: "image/", size: 0, url: FOREIGN} as never,
			null,
		);
		const viewer = new ImagesDisplay([file]);
		viewer.show();
		try {
			await vi.waitFor(() => expect(requested(viewer.background!)).toEqual([FOREIGN]));
		} finally {
			viewer.hide();
		}
	});
});

describe("an address that doesn't parse on its own", () => {
	it("a bot's relative media address, once Load is tapped, doesn't break the message's render", () => {
		const owner = {info: HOSTS, localuser: {refreshURL: async (u: string) => u}};
		const file = new File(
			{id: "r", filename: "r.png", content_type: "image/png", size: 1, url: "/r.png"} as never,
			owner as never,
		);
		const slot = document.createElement("div");
		slot.append(file.getHTML());

		expect(() => loadButton(slot)!.click()).not.toThrow();
		expect(() => file.getHTML()).not.toThrow();
	});
});

describe("gifv embeds", () => {
	it("a gifv embed on another host waits for Load, then renders the video and poster", () => {
		const slot = document.createElement("div");
		slot.append(
			new Embed(
				{
					type: "gifv",
					url: "https://tenor.com/view/a",
					video: {url: "https://media.tenor.com/a.mp4", width: 200, height: 100},
					thumbnail: {url: "https://thumbs.tenor.com/a.png", width: 200, height: 100},
				} as never,
				{channel: {guild: {localuser: {info: HOSTS}}}} as never,
			).generateHTML(),
		);

		expect(slot.querySelector("video")).toBeNull();
		expect(slot.textContent).toContain("media.tenor.com");
		expect(slot.textContent).toContain("thumbs.tenor.com");

		loadButton(slot)!.click();
		const video = slot.querySelector("video");
		expect(video?.src).toBe("https://media.tenor.com/a.mp4");
		expect(video?.poster).toBe("https://thumbs.tenor.com/a.png");
	});
});

describe("a Load tap on an embed is remembered while the message keeps that embed", () => {
	function embedOf(json: object) {
		const refreshIfNeeded = vi.fn(async (url: string) => url);
		const owner = {channel: {guild: {localuser: {refreshIfNeeded, info: HOSTS}}}};
		return new Embed(json as unknown as Args[0], owner as unknown as Args[1]);
	}
	const RICH = {
		type: "rich",
		title: "t",
		thumbnail: {url: FOREIGN},
		image: {url: "https://images.example/big.png"},
	};

	it("a rich embed drawn again after its Load shows its media at once", async () => {
		const rich = embedOf(RICH);
		const first = rich.generateHTML();
		loadButton(first)!.click();

		const again = rich.generateHTML();
		expect(gate(again)).toBeNull();
		await vi.waitFor(() => expect(requested(again)).toHaveLength(2));
		for (const img of again.querySelectorAll("img")) expect(img.hidden).toBe(false);
	});

	it("drawn again with no tap, it still asks", async () => {
		const rich = embedOf(RICH);
		rich.generateHTML();
		const again = rich.generateHTML();
		await settle();
		expect(requested(again)).toEqual([]);
		expect(gate(again)).not.toBeNull();
	});

	it("the tap is that embed's alone: another embed from the same host still asks", async () => {
		loadButton(embedOf(RICH).generateHTML())!.click();
		const other = embedOf(RICH).generateHTML();
		await settle();
		expect(requested(other)).toEqual([]);
		expect(gate(other)).not.toBeNull();
	});

	it("only the hosts the tap named: a picture the embed gains from another host asks again", async () => {
		const json = structuredClone(RICH) as typeof RICH & {footer?: object};
		const rich = embedOf(json);
		loadButton(rich.generateHTML())!.click();
		rich.json.footer = {text: "f", icon_url: "https://late.example/icon.png"} as never;

		const again = rich.generateHTML();
		await vi.waitFor(() => expect(requested(again)).toHaveLength(2));
		expect(requested(again).some((url) => url.includes("late.example"))).toBe(false);
		expect(gate(again)?.textContent).toContain(I18n.media.otherHost("late.example"));
	});

	// Own media is judged by its whole origin (isOwnMedia); a tap is kept the same way.
	it("the tap is for the scheme too: the same host in plain http asks again", async () => {
		const json = structuredClone(RICH) as typeof RICH & {footer?: object};
		const rich = embedOf(json);
		loadButton(rich.generateHTML())!.click();
		rich.json.footer = {text: "f", icon_url: "http://images.example/icon.png"} as never;

		const again = rich.generateHTML();
		await vi.waitFor(() => expect(requested(again)).toHaveLength(2));
		expect(requested(again).some((url) => url.startsWith("http://"))).toBe(false);
		expect(gate(again)?.textContent).toContain(I18n.media.otherHost("images.example"));
	});

	it("the tap is for the port too: the same host on another port asks again", async () => {
		const json = structuredClone(RICH) as typeof RICH & {footer?: object};
		const rich = embedOf(json);
		loadButton(rich.generateHTML())!.click();
		rich.json.footer = {text: "f", icon_url: "https://images.example:8443/icon.png"} as never;

		const again = rich.generateHTML();
		await vi.waitFor(() => expect(requested(again)).toHaveLength(2));
		expect(requested(again).some((url) => url.includes(":8443"))).toBe(false);
		expect(gate(again)?.textContent).toContain(I18n.media.otherHost("images.example:8443"));
	});

	it("a gifv embed asks again for a video that moved to plain http on the host it loaded from", () => {
		const gifv = embedOf({
			type: "gifv",
			url: "https://tenor.com/view/a",
			video: {url: "https://media.tenor.com/a.mp4", width: 200, height: 100},
			thumbnail: {url: "https://thumbs.tenor.com/a.png", width: 200, height: 100},
		});
		const slot = document.createElement("div");
		slot.append(gifv.generateHTML());
		loadButton(slot)!.click();
		(gifv.json.video as {url: string}).url = "http://media.tenor.com/a.mp4";

		const again = document.createElement("div");
		again.append(gifv.generateHTML());
		expect(again.querySelector("video")).toBeNull();
		expect(gate(again)?.textContent).toContain(I18n.media.otherHost("media.tenor.com"));
	});

	it("an image embed, a link preview and an article keep their tap too", async () => {
		for (const json of [
			{type: "image", image: {url: FOREIGN, width: 60, height: 40}},
			{type: "link", url: "https://site.example/", title: "s", thumbnail: {url: FOREIGN}},
			{
				type: "article",
				url: "https://site.example/",
				title: "s",
				thumbnail: {url: FOREIGN, width: 100, height: 50},
			},
		]) {
			const kind = embedOf(json);
			const slot = document.createElement("div");
			slot.append(kind.generateHTML());
			loadButton(slot)!.click();

			const again = document.createElement("div");
			again.append(kind.generateHTML());
			expect(gate(again), json.type).toBeNull();
			await vi.waitFor(() => expect(requested(again), json.type).toEqual([FOREIGN]));
		}
	});

	it("a gifv embed keeps its tap for the video and its poster", () => {
		const gifv = embedOf({
			type: "gifv",
			url: "https://tenor.com/view/a",
			video: {url: "https://media.tenor.com/a.mp4", width: 200, height: 100},
			thumbnail: {url: "https://thumbs.tenor.com/a.png", width: 200, height: 100},
		});
		const slot = document.createElement("div");
		slot.append(gifv.generateHTML());
		loadButton(slot)!.click();

		const again = document.createElement("div");
		again.append(gifv.generateHTML());
		expect(gate(again)).toBeNull();
		expect(again.querySelector("video")?.src).toBe("https://media.tenor.com/a.mp4");
	});
});
