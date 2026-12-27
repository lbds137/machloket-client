import {afterEach, expect, it, vi} from "vitest";

// ./localuser loads before anything else that pulls the app graph (CLAUDE.md).
const {Localuser} = await import("./localuser");
const {I18n} = await import("./i18n");
await I18n.done;

afterEach(() => {
	vi.restoreAllMocks();
	document.querySelector(".gifmenu")?.remove();
});

it("says which GIF provider is picked, not only by its fill", async () => {
	vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
		const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
		if (url.endsWith("/_spacebar/api/v1/integrations/gif/klipy")) {
			return Response.json({api_key: "tab-key"});
		}
		if (url.startsWith("https://api.klipy.com/api/v1/tab-key/gifs/categories")) {
			return Response.json({result: true, data: {categories: []}});
		}
		if (url.startsWith("https://api.klipy.com/api/v1/tab-key/gifs/trending")) {
			return Response.json({result: true, data: {data: []}});
		}
		return Response.json({
			categories: [{name: "TenorCat", src: `${location.origin}/t.gif`}],
			gifs: [],
		});
	});
	const user = Object.assign(Object.create(Localuser.prototype), {
		gifProviders: ["klipy", "tenor"],
		info: {api: `${location.origin}/api`},
		headers: {},
		favorites: {favoriteGifs: () => []},
	}) as InstanceType<typeof Localuser>;
	await user.makeGifBox(new DOMRect(0, 0, 10, 10));
	const tabs = [...document.querySelectorAll<HTMLButtonElement>(".gifProviderTabs button")];
	const pressed = () => tabs.map((tab) => `${tab.textContent} ${tab.ariaPressed}`);
	expect(pressed()).toEqual(["klipy true", "tenor false"]);
	tabs[1].click();
	expect(pressed()).toEqual(["klipy false", "tenor true"]);
	// Wait for the provider switch to finish rebuilding before teardown (L261).
	await vi.waitFor(() =>
		expect(document.querySelector<HTMLElement>(".gifmenu")?.textContent).toContain("TenorCat"),
	);
});
