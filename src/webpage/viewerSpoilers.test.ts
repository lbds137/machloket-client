import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {userEvent} from "vitest/browser";
import {dmMessage} from "./test/interactionFixture";

// The fixture loads localuser first: the app's modules evaluate correctly only in that order.
const {Components} = await import("./interactions/compontents");
const {MessageComponentType} = await import("./jsontypes");
const {File} = await import("./file");
const {animatePrefs} = await import("./utils/gifPlayback");

type Action = "show" | "blur" | "block";
const setSpoilers = (spoilerAction: Action) =>
	localStorage.setItem("userPreferences", JSON.stringify({spoilerAction}));

beforeEach(() => setSpoilers("blur"));
afterEach(() => {
	vi.restoreAllMocks();
	document.body.replaceChildren();
	localStorage.clear();
});

function bot() {
	const {channel, message} = dmMessage();
	// The fixture account has no session to re-sign its own CDN links with.
	message.localuser.refreshURL = async (url: string) => url;
	(channel.info as {cdn?: string}).cdn = "http://dm.test/cdn"; // The media below is on it: other hosts wait for a tap (mediaGate.test.ts).
	message.localuser.favorites = {hasGif: () => false} as never;
	return message;
}

/** Three pictures, the middle one a spoiler, described "first", "covered" and "last". */
const sources = {
	"a message's attachments": () => pictures(false),
	"a forward's attachments": () => pictures(true),
	"a bot's gallery": () => {
		const item = (description: string, spoiler: boolean) => ({
			media: {url: `http://dm.test/cdn/${description}.png`, content_type: "image/png"},
			description,
			spoiler,
		});
		const gallery = new Components(
			[
				{
					type: MessageComponentType.MediaGallery,
					items: [item("first", false), item("covered", true), item("last", false)],
				},
			] as never[],
			bot(),
		);
		return () => gallery.getHTML();
	},
};
function pictures(forwarded: boolean) {
	const owner = bot();
	const files = ["first", "covered", "last"].map((description, i) => {
		const filename = (description === "covered" ? "SPOILER_" : "") + description + ".png";
		const url = `http://dm.test/cdn/${filename}`;
		return new File(
			{id: `${i}`, filename, content_type: "image/png", size: 1, url, description} as never,
			owner,
		);
	});
	if (forwarded) for (const file of files) file.files = files;
	owner.attachments = forwarded ? [] : files;
	return () => {
		const html = document.createElement("div");
		html.className = "attachments";
		html.append(...files.map((file) => file.getHTML()));
		return html;
	};
}

/** Opens `img` in the viewer and steps right until it's back: the pictures seen, in order. */
function stepThrough(img: HTMLImageElement) {
	img.click();
	const viewer = document.querySelector<HTMLElement>(".background")!;
	const showing = () => viewer.querySelector("img")?.alt ?? viewer.textContent!;
	const seen = [showing()];
	for (let i = 0; i < 5; i++) {
		viewer.dispatchEvent(new KeyboardEvent("keydown", {key: "ArrowRight", bubbles: true}));
		if (showing() === seen[0]) break;
		seen.push(showing());
	}
	viewer.remove();
	return seen;
}
const picture = (html: HTMLElement, alt: string) =>
	html.querySelector<HTMLImageElement>(`img[alt="${alt}"]`)!;
const reveal = (html: HTMLElement) => html.querySelector<HTMLElement>(".fSpoil")!.click();

for (const [name, make] of Object.entries(sources)) {
	describe(`the picture viewer, stepping through ${name}`, () => {
		it("passes a covered picture by until it's revealed", () => {
			const html = make()();
			expect(stepThrough(picture(html, "first"))).toEqual(["first", "last"]);
			expect(stepThrough(picture(html, "last"))).toEqual(["last", "first"]);

			reveal(html);
			expect(stepThrough(picture(html, "first"))).toEqual(["first", "covered", "last"]);
			expect(stepThrough(picture(html, "covered"))).toEqual(["covered", "last", "first"]);
		});

		// The pins draw the chat's own message a second time.
		it("goes by the covers of the drawing that was clicked", () => {
			const draw = make();
			const [chat, pins] = [draw(), draw()];
			reveal(pins);
			expect(stepThrough(picture(chat, "first"))).toEqual(["first", "last"]);
			expect(stepThrough(picture(pins, "first"))).toEqual(["first", "covered", "last"]);
			reveal(chat);
			draw();
			expect(stepThrough(picture(chat, "first"))).toEqual(["first", "covered", "last"]);
		});

		it("never shows a blocked one", () => {
			setSpoilers("block");
			expect(stepThrough(picture(make()(), "first"))).toEqual(["first", "last"]);
		});

		it("shows it where spoilers are shown", () => {
			setSpoilers("show");
			expect(stepThrough(picture(make()(), "first"))).toEqual(["first", "covered", "last"]);
		});

		it("follows a change to block made after the draw", () => {
			const html = make()();
			reveal(html);
			setSpoilers("block");
			expect(stepThrough(picture(html, "first"))).toEqual(["first", "last"]);
			// Still in the chat, so a click opens the viewer: on the notice, not the picture.
			picture(html, "covered").click();
			const viewer = document.querySelector(".background")!;
			expect(viewer.querySelector(".fSpoilBlocked")).not.toBeNull();
			expect(viewer.querySelector("img")).toBeNull();
		});
	});
}

describe("Tab, around a covered panel that holds a GIF", () => {
	async function panel() {
		vi.spyOn(animatePrefs, "getMode").mockResolvedValue("hover");
		const media = {url: "http://dm.test/cdn/cat.gif", content_type: "image/gif"};
		const html = new Components(
			[
				{
					type: MessageComponentType.Container,
					spoiler: true,
					components: [{type: MessageComponentType.MediaGallery, items: [{media}]}],
				},
			] as never[],
			bot(),
		).getHTML();
		const [before, after] = [0, 1].map(() => document.createElement("button"));
		document.body.append(before, html, after);
		return {
			before,
			after,
			cover: html.querySelector<HTMLElement>(".componentSpoiler")!,
			img: html.querySelector("img")!,
		};
	}
	const settled = () => new Promise((res) => setTimeout(res, 50));

	it("passes the GIF by while it's covered, and reaches it after the reveal", async () => {
		const {before, after, cover, img} = await panel();
		await settled();
		before.focus();
		await userEvent.tab();
		expect(document.activeElement).toBe(cover);
		await userEvent.tab();
		expect(document.activeElement).toBe(after);

		cover.focus();
		await userEvent.keyboard("{Enter}");
		await userEvent.tab();
		expect(document.activeElement).toBe(img);
		expect(img.getAttribute("role")).toBe("button");
		expect(img.getAttribute("aria-label")).toBeTruthy();
		await userEvent.keyboard("{Enter}");
		expect(document.querySelector(".background img")).not.toBeNull();
	});

	it("reaches it too when the reveal comes before the GIF is known to move", async () => {
		const {before, cover, img} = await panel();
		cover.click();
		await settled();
		before.focus();
		await userEvent.tab();
		expect(document.activeElement).toBe(img);
		expect(img.getAttribute("aria-label")).toBeTruthy();
	});
});

it("Tab goes on from a cover that a key press revealed, not from the top of the page", async () => {
	const html = pictures(false)();
	const [before, after] = [0, 1].map(() => document.createElement("button"));
	document.body.append(before, html, after);
	html.querySelector<HTMLElement>(".fSpoil")!.focus();
	await userEvent.keyboard("{Enter}");
	expect(html.querySelector(".fSpoil")).toBeNull();
	await userEvent.tab();
	expect(document.activeElement).toBe(after);
});

it("a file un-marked as a spoiler in the composer loses its cover", () => {
	const blob = new globalThis.File(["x"], "SPOILER_cat.png", {type: "image/png"});
	const files = [blob];
	const html = File.initFromBlob(blob).upHTML(files, new WeakMap(), blob);
	expect(html.querySelector(".fSpoil")).not.toBeNull();

	const toggle = html.querySelector<HTMLElement>(".controls button")!;
	toggle.click();
	expect(files[0].name).toBe("cat.png");
	expect(html.querySelector(".fSpoil")).toBeNull();
	toggle.click();
	expect(files[0].name).toBe("SPOILER_cat.png");
	expect(html.querySelector(".fSpoil")).not.toBeNull();
});

it("the composer's own picture opens in the viewer even where spoilers are blocked", () => {
	setSpoilers("block");
	const blob = new globalThis.File(["x"], "cat.png", {type: "image/png"});
	const html = File.initFromBlob(blob).upHTML([blob], new WeakMap(), blob);
	html.querySelector<HTMLElement>(".controls button")!.click();
	reveal(html);
	html.querySelector("img")!.click();
	const viewer = document.querySelector(".background")!;
	expect(viewer.querySelector(".fSpoilBlocked")).toBeNull();
	expect(viewer.querySelector("img")).not.toBeNull();
});
