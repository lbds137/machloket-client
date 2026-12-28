import {beforeEach, describe, expect, it, vi} from "vitest";
import {userEvent} from "vitest/browser";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("./localuser");
const {File} = await import("./file");

it("draws a file card's icon as an SVG, not a character phones lack", () => {
	// "🗎" (U+1F5CE) isn't in Android's emoji font: the phone showed "?".
	const file = new File(
		{
			id: "1",
			filename: "notes.pdf",
			content_type: "application/pdf",
			size: 2048,
			url: "http://cdn.test/notes.pdf",
		} as never,
		null,
	);

	const card = file.createunknown();

	const icon = card.querySelector(".fileicon")!;
	expect(icon.textContent).toBe("");
	expect(icon.querySelector(".svgicon.svg-file")).not.toBeNull();
});

describe("an attachment's images", () => {
	const hex = (ms: number) => Math.round(ms).toString(16);
	function attachments(owner: object) {
		const json = (id: string, filename: string, content_type: string) =>
			({
				id,
				filename,
				content_type,
				size: 1,
				url: `http://cdn.test/attachments/1/${id}/${filename}?ex=${hex(Date.now() + 3600e3)}`,
			}) as never;
		const list = [
			new File(json("1", "clip.mp4", "video/mp4"), owner as never),
			new File(json("2", "a.png", "image/png"), owner as never),
			new File(json("3", "notes.pdf", "application/pdf"), owner as never),
			new File(json("4", "b.png", "image/png"), owner as never),
		];
		Object.assign(owner, {attachments: list});
		return list;
	}
	const owner = () => ({
		info: {cdn: "http://cdn.test"},
		localuser: {refreshURL: async (u: string) => u},
	});

	it("open a viewer that steps through the images only", async () => {
		const {ImagesDisplay} = await import("./disimg");
		let shown: {files: unknown[]; index: number} | undefined;
		const show = vi.spyOn(ImagesDisplay.prototype, "show").mockImplementation(function (
			this: never,
		) {
			shown = this;
		});
		try {
			const files = attachments(owner());
			(files[3].getHTML().querySelector("img") as HTMLImageElement).click();
			expect(shown?.files).toEqual([files[1], files[3]]);
			expect(shown?.index).toBe(1);
		} finally {
			show.mockRestore();
		}
	});

	it("re-sign a CDN link that expires within seconds or already has", () => {
		const file = attachments(owner())[1];
		const at = (ms: number) => `http://cdn.test/attachments/1/2/a.png?ex=${hex(ms)}`;
		expect(file.refreshURL(at(Date.now() + 3600e3))).toBeUndefined();
		expect(file.refreshURL(at(Date.now() + 2000))).toBeInstanceOf(Promise);
		expect(file.refreshURL(at(Date.now() - 2000))).toBeInstanceOf(Promise);
	});
});

it("the account's own link refresh uses the same expiry margin", async () => {
	const {Localuser} = await import("./localuser");
	const hex = (ms: number) => Math.round(ms).toString(16);
	const refreshURL = vi.fn(async (u: string) => u + "&fresh");
	const self = {info: {cdn: "http://cdn.test"}, refreshURL};
	const at = (ms: number) => `http://cdn.test/attachments/1/2/a.png?ex=${hex(ms)}`;
	const fresh = at(Date.now() + 3600e3);
	expect(await Localuser.prototype.refreshIfNeeded.call(self, fresh)).toBe(fresh);
	expect(await Localuser.prototype.refreshIfNeeded.call(self, at(Date.now() - 2000))).toContain(
		"&fresh",
	);
});

it("leaves a non-web attachment url off the file card's link", async () => {
	// Attachment urls come from the instance; a javascript: one would run on click.
	const file = new File(
		{
			id: "2",
			filename: "evil.txt",
			content_type: "text/plain",
			size: 1,
			url: "javascript:alert(1)",
		} as never,
		null,
	);

	const card = file.createunknown(Promise.resolve("javascript:alert(2)"));
	await Promise.resolve();

	const link = card.querySelector("a")!;
	expect(link.getAttribute("href")).toBeNull();
	expect(link.target).toBe("");
	expect(link.rel).toBe("");
});

it("keeps web and local-preview (blob:) attachment links in a new tab with noopener noreferrer", async () => {
	for (const url of ["https://cdn.test/a.txt", "blob:http://localhost/abc"]) {
		const card = new File(
			{id: "3", filename: "a.txt", content_type: "text/plain", size: 1, url} as never,
			null,
		).createunknown();
		const link = card.querySelector("a")!;
		expect(link.getAttribute("href")).toBe(url);
		expect(link.target).toBe("_blank");
		expect(link.rel).toBe("noopener noreferrer");
	}

	const refreshedCard = new File(
		{
			id: "4",
			filename: "fresh.txt",
			content_type: "text/plain",
			size: 1,
			url: "javascript:alert(1)",
		} as never,
		null,
	).createunknown(Promise.resolve("https://cdn.test/fresh.txt"));
	const refreshedLink = refreshedCard.querySelector("a")!;
	expect(refreshedLink.getAttribute("href")).toBeNull();
	expect(refreshedLink.target).toBe("");
	await vi.waitFor(() =>
		expect(refreshedLink.getAttribute("href")).toBe("https://cdn.test/fresh.txt"),
	);
	expect(refreshedLink.target).toBe("_blank");
	expect(refreshedLink.rel).toBe("noopener noreferrer");
});

it("toggling spoiler in upHTML updates the rendered attachment card filename", () => {
	const raw = new globalThis.File(["hi"], "SPOILER_plan.txt", {type: "text/plain"});
	const files: Blob[] = [raw];
	const map = new WeakMap<Blob, HTMLElement>();
	const f = File.initFromBlob(raw);
	const card = f.upHTML(files, map, raw);
	try {
		expect(card.querySelector(".filename")?.textContent).toBe("SPOILER_plan.txt");
		const toggle = card.querySelector<HTMLButtonElement>(".controls button")!;
		toggle.click();
		expect(f.filename).toBe("plan.txt");
		expect(card.querySelector(".filename")?.textContent).toBe("plan.txt");
		toggle.click();
		expect(f.filename).toBe("SPOILER_plan.txt");
		expect(card.querySelector(".filename")?.textContent).toBe("SPOILER_plan.txt");
	} finally {
		URL.revokeObjectURL(f.url);
	}
});

it("revokes a draft blob URL on delete or revokeUpHTML, not on spoiler toggle", () => {
	const createSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:draft-1");
	const revokeSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
	try {
		const raw = new globalThis.File(["hi"], "note.txt", {type: "text/plain"});
		const files: Blob[] = [raw];
		const map = new WeakMap<Blob, HTMLElement>();
		const card = File.initFromBlob(raw).upHTML(files, map, raw);
		expect(createSpy).toHaveBeenCalledTimes(1);

		const [spoilerBtn, deleteBtn] = Array.from(
			card.querySelectorAll<HTMLButtonElement>(".controls button"),
		);
		spoilerBtn.click();
		expect(revokeSpy).not.toHaveBeenCalled();

		deleteBtn.click();
		expect(revokeSpy).toHaveBeenCalledTimes(1);
		expect(revokeSpy).toHaveBeenCalledWith("blob:draft-1");

		// Calling revokeUpHTML again on the same element is a no-op.
		File.revokeUpHTML(card);
		expect(revokeSpy).toHaveBeenCalledTimes(1);

		createSpy.mockReturnValue("blob:draft-2");
		const raw2 = new globalThis.File(["bye"], "note2.txt", {type: "text/plain"});
		const card2 = File.initFromBlob(raw2).upHTML([raw2], new WeakMap(), raw2);
		File.revokeUpHTML(card2);
		File.revokeUpHTML(card2);
		expect(revokeSpy).toHaveBeenCalledTimes(2);
		expect(revokeSpy).toHaveBeenLastCalledWith("blob:draft-2");
	} finally {
		createSpy.mockRestore();
		revokeSpy.mockRestore();
	}
});

describe("a video attachment", () => {
	function videoOf(width: number | undefined, height: number | undefined, fullScreen = false) {
		const file = new File(
			{
				id: "9",
				filename: "clip.mp4",
				content_type: "video/mp4",
				size: 1,
				url: "http://cdn.test/clip.mp4",
				width,
				height,
			} as never,
			null,
			// The account's own CDN: a video from anywhere else waits for a tap (mediaGate.test.ts).
			{cdn: "http://cdn.test"},
		);
		const html = file.getHTML(false, fullScreen);
		return (html instanceof HTMLVideoElement ? html : html.querySelector("video"))!;
	}

	it("is scaled into the same box as an image, keeping its shape", () => {
		const portrait = videoOf(1080, 1920);
		expect(portrait.height).toBe(288);
		expect(portrait.width).toBe(162);

		const landscape = videoOf(1920, 1080);
		expect(landscape.width).toBe(288);
		expect(landscape.height).toBe(162);
	});

	// A pin, not red-first: a video smaller than the box keeps its own size.
	it("smaller than the box, keeps its size", () => {
		const small = videoOf(200, 100);
		expect([small.width, small.height]).toEqual([200, 100]);
	});

	it("with only one size known, that one is capped to the box", () => {
		expect(videoOf(undefined, 1920).height).toBe(288);
		expect(videoOf(1920, undefined).width).toBe(288);
	});

	// A pin: the full-screen viewer shows the source's own size.
	it("full screen keeps the source's size", () => {
		const full = videoOf(1080, 1920, true);
		expect([full.width, full.height]).toEqual([1080, 1920]);
	});
});

describe("what the sender says a picture or video shows", () => {
	beforeEach(() => localStorage.clear());
	const file = (filename: string, content_type: string, description: unknown) =>
		new File(
			{
				id: "9",
				filename,
				content_type,
				size: 1,
				url: `http://cdn.test/${filename}`,
				description,
			} as never,
			null,
			// The account's own CDN: media from anywhere else waits for a tap (mediaGate.test.ts).
			{cdn: "http://cdn.test"},
		);

	it("is the picture's alt text, in the chat and in the viewer", () => {
		const cat = file("cat.png", "image/png", "A cat asleep");
		expect(cat.getHTML().querySelector("img")!.alt).toBe("A cat asleep");
		expect(cat.getHTML(false, true).querySelector("img")!.alt).toBe("A cat asleep");
	});

	it("names a video", () => {
		const video = file("cat.mp4", "video/mp4", "A cat running").getHTML();
		expect(video.getAttribute("aria-label")).toBe("A cat running");
	});

	// A picture that fails to load paints its alt text, which a cover only blurs.
	it("is held back while a spoiler covers it", () => {
		const picture = file("SPOILER_cat.png", "image/png", "The butler").getHTML();
		const video = file("SPOILER_cat.mp4", "video/mp4", "The butler").getHTML();
		expect(picture.outerHTML + video.outerHTML).not.toContain("The butler");

		for (const html of [picture, video]) html.querySelector<HTMLElement>(".fSpoil")!.click();
		expect(picture.querySelector("img")!.alt).toBe("The butler");
		expect(video.querySelector("video")!.getAttribute("aria-label")).toBe("The butler");
	});

	it("names an animated picture's button in place of its filename", async () => {
		const {animatePrefs} = await import("./utils/gifPlayback");
		vi.spyOn(animatePrefs, "getMode").mockResolvedValue("hover");
		try {
			const button = async (description?: string) => {
				const html = file("cat.gif", "image/gif", description).getHTML();
				const img = html.querySelector("img")!;
				await vi.waitFor(() => expect(img.getAttribute("role")).toBe("button"));
				await new Promise((res) => setTimeout(res));
				return img;
			};
			// The label would win over the alt text.
			const described = await button("A cat asleep");
			expect(described.hasAttribute("aria-label")).toBe(false);
			expect(described.alt).toBe("A cat asleep");
			expect((await button()).getAttribute("aria-label")).toBe("cat.gif");
		} finally {
			vi.restoreAllMocks();
		}
	});

	for (const none of [undefined, null, "", "  ", 5, {}]) {
		it(`is left out when it's ${JSON.stringify(none)}`, () => {
			const img = file("cat.png", "image/png", none).getHTML().querySelector("img")!;
			expect(img.hasAttribute("alt")).toBe(false);
		});
	}
});

it("Tab passes a covered video by until it's revealed", async () => {
	localStorage.clear();
	const html = new File(
		{
			id: "9",
			filename: "SPOILER_clip.mp4",
			content_type: "video/mp4",
			size: 1,
			url: "http://cdn.test/clip.mp4",
		} as never,
		null,
		{cdn: "http://cdn.test"},
	).getHTML();
	const before = document.createElement("button");
	document.body.append(before, html);
	try {
		const cover = html.querySelector<HTMLElement>(".fSpoil")!;
		// Real key presses: a script's focus() reaches a video even where it's inert.
		before.focus();
		await userEvent.tab();
		expect(document.activeElement).toBe(cover);

		cover.click();
		before.focus();
		await userEvent.tab();
		expect(document.activeElement).toBe(html.querySelector("video"));
	} finally {
		before.remove();
		html.remove();
	}
});

describe("a spoiler-tagged attachment follows the sensitive-content setting", () => {
	beforeEach(() => {
		localStorage.clear();
	});
	const hex = (ms: number) => Math.round(ms).toString(16);
	function spoilerFile() {
		const owner = {info: {cdn: "http://cdn.test"}, localuser: {refreshURL: async (u: string) => u}};
		return new File(
			{
				id: "9",
				filename: "SPOILER_kekw.png",
				content_type: "image/png",
				size: 1,
				url: `http://cdn.test/attachments/1/9/SPOILER_kekw.png?ex=${hex(Date.now() + 3600e3)}`,
				width: 320,
				height: 240,
			} as never,
			owner as never,
		);
	}

	it("blurs by default: covered until revealed", () => {
		const html = spoilerFile().getHTML();
		expect(html.querySelector(".fSpoil")).not.toBeNull();
		expect(html.querySelector("img")).not.toBeNull();
	});

	it("show renders the media raw, with no cover", () => {
		localStorage.setItem("userPreferences", JSON.stringify({spoilerAction: "show"}));
		const html = spoilerFile().getHTML();
		expect(html.querySelector(".fSpoil")).toBeNull();
		expect(html.querySelector("img")).not.toBeNull();
	});

	it("block replaces the media with a blocked placeholder", () => {
		localStorage.setItem("userPreferences", JSON.stringify({spoilerAction: "block"}));
		const html = spoilerFile().getHTML();
		expect(html.querySelector(".fSpoilBlocked")).not.toBeNull();
		expect(html.querySelector("img")).toBeNull();
	});

	it("the upload preview is covered, never blocked", () => {
		localStorage.setItem("userPreferences", JSON.stringify({spoilerAction: "block"}));
		const html = spoilerFile().getHTML(true);
		expect(html.querySelector("img")).not.toBeNull();
		expect(html.querySelector(".fSpoil")).not.toBeNull();
		expect(html.querySelector(".fSpoilBlocked")).toBeNull();
	});

	it('gives the .fSpoil overlay tabIndex 0 and role="button"', () => {
		const spoil = spoilerFile().getHTML().querySelector(".fSpoil") as HTMLElement;
		expect(spoil.tabIndex).toBe(0);
		expect(spoil.getAttribute("role")).toBe("button");
	});

	it("removes the .fSpoil overlay and prevents default on Enter and Space", () => {
		const byEnter = spoilerFile().getHTML();
		const enterSpoil = byEnter.querySelector(".fSpoil") as HTMLElement;
		const enterEv = new KeyboardEvent("keydown", {
			key: "Enter",
			bubbles: true,
			cancelable: true,
		});
		enterSpoil.dispatchEvent(enterEv);
		expect(byEnter.querySelector(".fSpoil")).toBeNull();
		expect(enterEv.defaultPrevented).toBe(true);

		const bySpace = spoilerFile().getHTML();
		const spaceSpoil = bySpace.querySelector(".fSpoil") as HTMLElement;
		const spaceEv = new KeyboardEvent("keydown", {
			key: " ",
			bubbles: true,
			cancelable: true,
		});
		spaceSpoil.dispatchEvent(spaceEv);
		expect(bySpace.querySelector(".fSpoil")).toBeNull();
		expect(spaceEv.defaultPrevented).toBe(true);
	});

	it("stops the reveal keydown from reaching a listener on the overlay's parent", () => {
		const html = spoilerFile().getHTML();
		const onParentKey = vi.fn();
		html.addEventListener("keydown", onParentKey);
		const spoil = html.querySelector(".fSpoil") as HTMLElement;
		spoil.dispatchEvent(
			new KeyboardEvent("keydown", {
				key: "Enter",
				bubbles: true,
				cancelable: true,
			}),
		);
		expect(onParentKey).not.toHaveBeenCalled();
	});

	it("leaves the .fSpoil overlay in place and does not prevent default on another key", () => {
		const html = spoilerFile().getHTML();
		const spoil = html.querySelector(".fSpoil") as HTMLElement;
		const ev = new KeyboardEvent("keydown", {
			key: "a",
			bubbles: true,
			cancelable: true,
		});
		spoil.dispatchEvent(ev);
		expect(html.querySelector(".fSpoil")).not.toBeNull();
		expect(ev.defaultPrevented).toBe(false);
	});

	it("removes the .fSpoil overlay on click", () => {
		const html = spoilerFile().getHTML();
		(html.querySelector(".fSpoil") as HTMLElement).click();
		expect(html.querySelector(".fSpoil")).toBeNull();
	});

	it("focusable animated image attachment has role=button and opens ImagesDisplay on Enter/Space once unspoiled (PR #315(3))", async () => {
		const {animatePrefs} = await import("./utils/gifPlayback");
		const {ImagesDisplay} = await import("./disimg");
		vi.spyOn(animatePrefs, "getMode").mockResolvedValue("hover");
		const show = vi.spyOn(ImagesDisplay.prototype, "show").mockImplementation(() => {});
		try {
			const gif = new File(
				{
					id: "9",
					filename: "SPOILER_cat.gif",
					content_type: "image/gif",
					size: 100,
					url: "http://cdn.test/attachments/1/9/cat.gif",
				} as never,
				null,
				{cdn: "http://cdn.test"},
			);
			const html = gif.getHTML();
			const img = html.querySelector<HTMLImageElement>("img")!;
			await vi.waitFor(() => expect(img.tabIndex).toBe(0));
			expect(img.getAttribute("role")).toBe("button");
			await vi.waitFor(() => expect(img.getAttribute("aria-label")).toBe("cat.gif"));

			// While covered by the blur spoiler, img is inert and neither click nor Enter opens the viewer.
			expect(img.inert).toBe(true);
			img.click();
			img.dispatchEvent(
				new KeyboardEvent("keydown", {key: "Enter", bubbles: true, cancelable: true}),
			);
			expect(show).not.toHaveBeenCalled();

			// Revealing the spoiler lifts inert and lets Enter and Space open ImagesDisplay.
			(html.querySelector(".fSpoil") as HTMLElement).click();
			expect(img.inert).toBe(false);
			const enterEv = new KeyboardEvent("keydown", {key: "Enter", bubbles: true, cancelable: true});
			img.dispatchEvent(enterEv);
			expect(enterEv.defaultPrevented).toBe(true);
			expect(show).toHaveBeenCalledTimes(1);

			const spaceEv = new KeyboardEvent("keydown", {key: " ", bubbles: true, cancelable: true});
			img.dispatchEvent(spaceEv);
			expect(spaceEv.defaultPrevented).toBe(true);
			expect(show).toHaveBeenCalledTimes(2);
		} finally {
			vi.restoreAllMocks();
		}
	});
});
