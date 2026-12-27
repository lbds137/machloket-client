import {expect, it, onTestFinished, vi} from "vitest";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first).
await import("./localuser");
const {Embed} = await import("./embed");
type Args = ConstructorParameters<typeof Embed>;

const VIDEO_URL = "https://www.youtube.com/embed/e2eFixtured01";

/** The player a tap on the poster swaps in, for a video embed with these sizes. */
function tappedPlayer(video: object, thumbnail: object = {width: 480, height: 360}) {
	const refreshIfNeeded = vi.fn(async (url: string) => url);
	// i.example is the account's own CDN: a poster on another host waits for a tap (mediaGate.test.ts).
	const owner = {
		channel: {guild: {localuser: {refreshIfNeeded, info: {cdn: "https://i.example"}}}},
	};
	const json = {
		type: "video",
		author: {},
		provider: {name: "YouTube"},
		title: "clip",
		video: {url: VIDEO_URL, ...video},
		thumbnail: {url: "https://i.example/poster.jpg", ...thumbnail},
	};
	const html = new Embed(json as unknown as Args[0], owner as unknown as Args[1]).generateHTML();
	html.querySelector<HTMLImageElement>("img")!.click();
	return html.querySelector("iframe")!;
}

// A 4:3 poster on a 16:9 video is why the video's own size comes first: the poster's shape
// letterboxes the player.
it("the player takes its size from the video, not its poster", () => {
	const player = tappedPlayer({width: 1280, height: 720});

	expect(player.style.width).toBe("1280px");
	expect(player.style.aspectRatio).toBe("1280 / 720");
});

it.each([
	["no size", {}],
	["null sizes", {width: null, height: null}],
	["only a width", {width: 1280}],
	["only a height", {height: 720}],
])("a video with %s takes the poster's size whole", (_label, video) => {
	const player = tappedPlayer(video);

	expect(player.style.width).toBe("480px");
	expect(player.style.aspectRatio).toBe("480 / 360");
});

it("with no size on either, the player is left to its default box", () => {
	const player = tappedPlayer({}, {});

	expect(player.style.width).toBe("");
	expect(player.style.aspectRatio).toBe("");
});

/** An article embed's image, still waiting for its file. */
function articleImage(size: object) {
	const refreshIfNeeded = () => new Promise(() => {});
	const owner = {
		channel: {guild: {localuser: {refreshIfNeeded, info: {cdn: "https://i.example"}}}},
	};
	const json = {
		type: "article",
		title: "post",
		url: "https://example.test/post",
		thumbnail: {url: "https://i.example/thumb.jpg", ...size},
	};
	const html = new Embed(json as unknown as Args[0], owner as unknown as Args[1]).generateHTML();
	return html.querySelector<HTMLImageElement>("img")!;
}

it("an article thumbnail with width but no height scales without producing NaNpx", () => {
	const img = articleImage({width: 800});

	expect(img.style.width).toBe("384px");
	expect(img.style.aspectRatio).toBe("");
});

/** The image's box in a column this wide. */
function boxIn(columnWidth: number, img: HTMLImageElement) {
	const column = document.createElement("div");
	column.style.width = columnWidth + "px";
	// Stands in for `.message img` in style.css, which isn't loaded here.
	img.style.maxWidth = "100%";
	column.append(img);
	document.body.append(column);
	onTestFinished(() => column.remove());
	return img.getBoundingClientRect();
}

it.each([
	["at its full size", 600, 384, 192],
	["on a narrow screen", 200, 200, 100],
])("an article image takes its height before it loads, %s", (_label, column, width, height) => {
	const box = boxIn(column, articleImage({width: 800, height: 400}));

	expect(box.width).toBeCloseTo(width, 0);
	expect(box.height).toBeCloseTo(height, 0);
});

it("an article image whose file isn't the shape the embed said keeps the file's shape", async () => {
	const square = document.createElement("canvas");
	square.width = square.height = 20;
	const img = articleImage({width: 800, height: 400});
	boxIn(600, img);
	img.src = square.toDataURL();
	await img.decode();

	const box = img.getBoundingClientRect();
	expect(box.height).toBeCloseTo(box.width, 0);
});
