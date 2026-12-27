import {afterEach, describe, expect, it, vi} from "vitest";
import {dmMessage} from "../test/interactionFixture";

// The app's modules import each other in cycles that evaluate correctly only in the entry's
// order (index.ts imports localuser first); the fixture loads localuser first.
const {Components} = await import("./compontents");
const {MessageComponentType} = await import("../jsontypes");
const {I18n} = await import("../i18n");
await I18n.done;

afterEach(() => vi.restoreAllMocks());

/** A message with one button and one select, and what its interaction line was told. */
function messageWithControls() {
	const {localuser, message} = dmMessage();
	const shown = vi.spyOn(message, "interactionEvents").mockImplementation(() => {});
	const [button, select] = new Components(
		[
			{type: 2, style: 1, custom_id: "go", label: "Go"},
			{type: 3, custom_id: "pick", options: [{label: "Large", value: "l"}]},
		],
		message,
	).components as unknown as [
		{clickEvent: () => Promise<void>},
		{submit: (values: string[]) => Promise<void>},
	];
	const failures = () => shown.mock.calls.filter(([e]) => e.t === "INTERACTION_FAILURE");
	return {localuser, button, select, failures};
}

describe("a button or select the instance refuses", () => {
	for (const [label, answer] of [
		["refused", () => Promise.resolve(Response.json({message: "Unknown"}, {status: 404}))],
		["unreachable", () => Promise.reject(new TypeError("Failed to fetch"))],
	] as const) {
		it(`(${label}) shows the interaction failed and forgets it`, async () => {
			vi.spyOn(globalThis, "fetch").mockImplementation(answer);
			const {localuser, button, select, failures} = messageWithControls();

			await button.clickEvent();
			await select.submit(["l"]);

			expect(failures()).toHaveLength(2);
			expect(localuser.interNonceMap.size).toBe(0);
			expect(localuser.interactionNonces.size).toBe(0);
		});
	}

	it("an accepted click waits for the bot instead", async () => {
		vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, {status: 204}));
		const {localuser, button, failures} = messageWithControls();

		await button.clickEvent();

		expect(failures()).toHaveLength(0);
		expect(localuser.interNonceMap.size).toBe(1);
	});
});

describe("malformed and unimplemented components", () => {
	it("tolerates missing nested arrays, malformed items, and bad colors without throwing or logging errors", () => {
		const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
		const {channel, message} = dmMessage();
		(channel.info as {cdn?: string}).cdn = "http://dm.test/cdn";
		const comps = new Components(
			[
				{type: MessageComponentType.MediaGallery} as never,
				{
					type: MessageComponentType.MediaGallery,
					items: [
						{media: {}},
						{
							media: {
								id: "ok-1",
								url: "https://cdn.example/ok.png",
								content_type: 123,
							},
						},
					],
				} as never,
				{type: MessageComponentType.Thumbnail} as never,
				{type: MessageComponentType.Section} as never,
				{type: MessageComponentType.Container, accent_color: null} as never,
				{type: MessageComponentType.ActionRow} as never,
				{type: MessageComponentType.Button, style: 99, label: "Weird"} as never,
				{
					type: MessageComponentType.StringSelect,
					custom_id: "s",
					options: [{label: 123, value: "v"}],
				} as never,
				{type: MessageComponentType.TextDisplay, content: "ok"} as never,
			],
			message,
		);

		const html = comps.getHTML();
		expect(html.textContent).toContain("ok");
		expect(html.textContent).toContain("Weird");
		expect(errSpy).not.toHaveBeenCalled();
	});

	it("reports unimplemented valid integer component types (1..20) as notImpl and others as nonsence", () => {
		const {message} = dmMessage();
		const comps = new Components(
			[
				{type: 5} as never,
				{type: 6} as never,
				{type: 1.5} as never,
				{type: 0} as never,
				{type: 99} as never,
			],
			message,
		);
		const spans = Array.from(comps.getHTML().querySelectorAll("span")).map((s) => s.textContent);

		expect(spans).toEqual([
			I18n.interactions.notImpl("5"),
			I18n.interactions.notImpl("6"),
			I18n.interactions.nonsence("1.5"),
			I18n.interactions.nonsence("0"),
			I18n.interactions.nonsence("99"),
		]);
	});

	it("isolates a throwing child component so sibling components still render", () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		const {message} = dmMessage();
		const comps = new Components(
			[
				{type: MessageComponentType.TextDisplay, content: "broken"} as never,
				{type: MessageComponentType.TextDisplay, content: "surviving"} as never,
			],
			message,
		);
		vi.spyOn(comps.components[0], "getHTML").mockImplementation(() => {
			throw new Error("render boom");
		});

		const html = comps.getHTML();
		expect(html.textContent).toContain("surviving");
	});

	it("drops non-http(s) media URLs from MediaGallery and Thumbnail (PR #280(3))", () => {
		const {channel, message} = dmMessage();
		// Account's own CDN / API (https and http); media from other hosts waits for a Load tap.
		// A day's expiry keeps refreshURL off the fixture account's minimal stub.
		const ex = `?ex=${(Date.now() + 864e5).toString(16)}`;
		(channel.info as {cdn?: string; api?: string}).cdn = "https://cdn.example";
		(channel.info as {cdn?: string; api?: string}).api = "http://cdn.example";
		const comps = new Components(
			[
				{
					type: MessageComponentType.MediaGallery,
					items: [
						{media: {id: "js", url: "javascript:alert(1)", content_type: "image/png"}},
						{media: {id: "data", url: "data:image/png;base64,AAAA", content_type: "image/png"}},
						{
							media: {
								id: "bad-proxy",
								url: `https://cdn.example/ok.png${ex}`,
								proxy_url: "javascript:alert(1)",
								content_type: "image/png",
							},
						},
						{
							media: {
								id: "good",
								url: `https://cdn.example/ok.png${ex}`,
								content_type: "image/png",
							},
						},
					],
				} as never,
				{
					type: MessageComponentType.Thumbnail,
					media: {id: "t-js", url: "javascript:alert(1)", content_type: "image/png"},
				} as never,
				{
					type: MessageComponentType.Thumbnail,
					media: {
						id: "t-good",
						url: `http://cdn.example/thumb.png${ex}`,
						content_type: "image/png",
					},
				} as never,
			],
			message,
		);

		const html = comps.getHTML();
		expect(html.querySelectorAll(".mediaDisp img")).toHaveLength(1);
		// Only the valid http Thumbnail renders an img (the javascript: one renders an empty div).
		expect(html.querySelectorAll("img")).toHaveLength(2);
	});

	it("applies --accent-color for valid RGB 0 and omits it for invalid colors (PR #280(5))", () => {
		const {message} = dmMessage();
		const comps = new Components(
			[
				{type: MessageComponentType.Container, accent_color: 0} as never,
				{type: MessageComponentType.Container, accent_color: -1} as never,
				{type: MessageComponentType.Container, accent_color: 0x1000000} as never,
			],
			message,
		);

		const containers = Array.from(comps.getHTML().querySelectorAll<HTMLElement>(".displayComp"));
		expect(containers[0].style.getPropertyValue("--accent-color")).toBe("#000000");
		expect(containers[1].style.getPropertyValue("--accent-color")).toBe("");
		expect(containers[2].style.getPropertyValue("--accent-color")).toBe("");
	});
});
