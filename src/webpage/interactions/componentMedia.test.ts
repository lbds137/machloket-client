import {afterEach, beforeEach, describe, expect, it} from "vitest";
import {dmMessage} from "../test/interactionFixture";

// The fixture loads localuser first: the app's modules evaluate correctly only in that order.
const {Components} = await import("./compontents");
const {MessageComponentType} = await import("../jsontypes");
const {File} = await import("../file");
const {I18n} = await import("../i18n");
// @ts-expect-error Vite's ?inline import returns the stylesheet text.
const {default: style} = await import("../public/style.css?inline");
await I18n.done;

// On the fixture account's own CDN, where the server keeps its copies: media on another host waits
// for a tap (mediaGate.test.ts).
const PROXY = "https://media.example/attachments/200/500";

/** `components` drawn as a bot's message shows them. */
function drawn(...components: object[]) {
	const {channel, message} = dmMessage();
	(channel.info as {cdn?: string}).cdn = "https://media.example";
	// The fixture account has no session to re-sign its own CDN links with.
	message.localuser.refreshURL = async (url: string) => url;
	return new Components(components as never[], message).getHTML();
}

// The spoiler choice is read from localStorage.
beforeEach(() => localStorage.clear());

describe("a File component", () => {
	const file = {
		type: MessageComponentType.File,
		file: {
			id: "1",
			url: "https://origin.example/report.pdf",
			proxy_url: `${PROXY}/report.pdf`,
			content_type: "application/pdf",
		},
		name: "report.pdf",
		size: 2048,
		spoiler: false,
	};

	it("shows its name and size, and links to the proxied file", () => {
		const html = drawn(file);

		const link = html.querySelector<HTMLAnchorElement>(".unknownfile a");
		expect(link?.textContent).toBe("report.pdf");
		expect(link?.href).toBe(`${PROXY}/report.pdf`);
		expect(html.querySelector(".unknownfile .filesize")?.textContent).toContain("2 kB");
		expect(html.querySelector(".fSpoil")).toBeNull();
	});

	it("is a file card for a picture too, whose name a preview would drop", () => {
		const html = drawn({
			...file,
			name: "cat.png",
			file: {...file.file, proxy_url: `${PROXY}/cat.png`, content_type: "image/png"},
		});

		expect(html.querySelector(".unknownfile a")?.textContent).toBe("cat.png");
		expect(html.querySelector("img")).toBeNull();
	});

	it("is covered when it's a spoiler, until it's revealed", () => {
		const html = drawn({...file, spoiler: true});

		const cover = html.querySelector<HTMLElement>(".unknownfile .fSpoil");
		expect(cover?.textContent).toBe(I18n.spoiler());
		cover?.click();
		expect(html.querySelector(".fSpoil")).toBeNull();
	});

	it("draws inside a container", () => {
		const html = drawn({type: MessageComponentType.Container, components: [file]});

		expect(html.querySelector(".displayComp .unknownfile a")?.textContent).toBe("report.pdf");
	});

	it("without a web address or a usable name and size leaves its neighbours alone", () => {
		const html = drawn(
			{type: MessageComponentType.File},
			{...file, file: {url: "javascript:alert(1)"}},
			{...file, name: 5, size: "big"},
			{type: MessageComponentType.TextDisplay, content: "after"},
		);

		expect(html.querySelectorAll(".unknownfile")).toHaveLength(1);
		expect(html.querySelector("a")?.protocol).toBe("https:");
		expect(html.textContent).toContain("after");
	});
});

describe("a gallery picture the server could not fetch", () => {
	const gallery = (media: object) =>
		drawn({type: MessageComponentType.MediaGallery, items: [{media}]});

	it("is drawn as a picture, so it shows as a broken one", async () => {
		const html = gallery({
			url: "https://gone.example/x.png",
			proxy_url: `${PROXY}/unavailable`,
			loading_state: 3,
		});

		// The address is set once the animation setting has been read.
		await expect
			.poll(() => html.querySelector<HTMLImageElement>(".mediaDisp img")?.src)
			.toBe(`${PROXY}/unavailable`);
		expect(html.querySelector(".unknownfile")).toBeNull();
	});

	it("is a picture too when the server gives it the type of any file", () => {
		const html = gallery({
			url: "https://gone.example/x.png",
			proxy_url: `${PROXY}/unavailable`,
			content_type: "application/octet-stream",
			loading_state: 3,
		});
		expect(html.querySelector("img")).not.toBeNull();
		expect(html.querySelector(".unknownfile")).toBeNull();
	});

	it("keeps the type the server does name, and guesses none for media that loaded", () => {
		const video = gallery({
			url: "https://origin.example/v",
			proxy_url: `${PROXY}/v`,
			content_type: "video/mp4",
			loading_state: 3,
		});
		expect(video.querySelector("video")).not.toBeNull();

		const untyped = gallery({
			url: "https://origin.example/v",
			proxy_url: `${PROXY}/v`,
			loading_state: 2,
		});
		expect(untyped.querySelector("img")).toBeNull();
	});
});

describe("the description a bot gives a picture", () => {
	const media = {url: "https://media.example/a.png", content_type: "image/png"};
	const gallery = (...items: object[]) => ({type: MessageComponentType.MediaGallery, items});
	const thumbnail = (extra: object) => ({
		type: MessageComponentType.Section,
		components: [],
		accessory: {type: MessageComponentType.Thumbnail, media, ...extra},
	});

	it("is the alt text of a gallery picture and of a thumbnail", () => {
		const html = drawn(
			gallery({media, description: "A cat"}, {media}),
			thumbnail({description: "A dog"}),
		);
		const alts = [...html.querySelectorAll("img")].map((img) => img.getAttribute("alt"));
		expect(alts).toEqual(["A cat", null, "A dog"]);
	});

	it("stays out of the page while a spoiler covers it", () => {
		const extra = {description: "The butler", spoiler: true};
		const html = drawn(gallery({media, ...extra}), thumbnail(extra));
		expect(html.outerHTML).not.toContain("The butler");

		for (const cover of html.querySelectorAll<HTMLElement>(".fSpoil")) cover.click();
		expect([...html.querySelectorAll("img")].map((img) => img.alt)).toEqual([
			"The butler",
			"The butler",
		]);
	});
});

describe("laid out", () => {
	let sheet: HTMLStyleElement;
	beforeEach(() => {
		sheet = document.createElement("style");
		sheet.textContent = style;
		document.head.append(sheet);
	});
	afterEach(() => {
		sheet.remove();
		document.body.replaceChildren();
	});

	it("a covered file's name can't be read or reached until it's revealed", () => {
		const html = drawn({
			type: MessageComponentType.File,
			file: {url: "https://origin.example/x.pdf", proxy_url: `${PROXY}/x.pdf`},
			name: "secret.pdf",
			size: 1,
			spoiler: true,
		});
		document.body.append(html);
		const card = html.querySelector<HTMLElement>(".unknownfile")!;
		const cover = card.querySelector<HTMLElement>(".fSpoil")!;
		const link = card.querySelector("a")!;

		expect(getComputedStyle(link).visibility).toBe("hidden");
		expect(getComputedStyle(cover).visibility).toBe("visible");
		expect(cover.getBoundingClientRect().left).toBe(card.getBoundingClientRect().left);

		cover.click();
		expect(getComputedStyle(link).visibility).toBe("visible");
	});

	it("so are a covered sound's title and controls", () => {
		const media = {url: "https://media.example/x", content_type: "audio/mpeg"};
		const html = drawn({type: MessageComponentType.MediaGallery, items: [{media, spoiler: true}]});
		document.body.append(html);
		const seek = html.querySelector(".Mplayer input")!;

		expect(getComputedStyle(seek).visibility).toBe("hidden");
		html.querySelector<HTMLElement>(".Mplayer > .fSpoil")!.click();
		expect(getComputedStyle(seek).visibility).toBe("visible");
	});

	it("a file waiting in the composer keeps its name in view, spoiler or not", () => {
		const blob = new globalThis.File(["x"], "SPOILER_plan.txt", {type: "text/plain"});
		document.body.append(File.initFromBlob(blob).upHTML([blob], new WeakMap(), blob));

		const link = document.body.querySelector(".containedFile .unknownfile a")!;
		expect(document.body.querySelector(".fSpoil")).not.toBeNull();
		expect(getComputedStyle(link).visibility).toBe("visible");
	});

	it("a broken gallery picture is one whole icon wide, even with no known size", async () => {
		const img = document.createElement("img");
		img.className = "messageimg error";
		// The theme's, without which the whole background is dropped.
		img.style.setProperty("--secondary-bg", "black");
		const failed = new Promise((res) => img.addEventListener("error", res, {once: true}));
		img.src = "data:image/png,broken";
		await failed;
		const html = drawn({
			type: MessageComponentType.MediaGallery,
			items: [{media: {url: "https://media.example/x.png", loading_state: 3}}],
		});
		html.querySelector(".mediaDisp img")!.replaceWith(img);
		document.body.append(html);

		expect(img.getBoundingClientRect().width).toBeGreaterThanOrEqual(150);
		expect(getComputedStyle(img, "::after").backgroundRepeat).toBe("no-repeat");
	});
});
