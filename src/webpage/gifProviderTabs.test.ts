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
	vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
		Response.json({categories: [], gifs: []}),
	);
	await Localuser.prototype.makeGifBox.call(
		{
			gifProviders: ["klipy", "tenor"],
			info: {api: `${location.origin}/api`},
			headers: {},
			favorites: {favoriteGifs: () => []},
		},
		new DOMRect(0, 0, 10, 10),
	);
	const tabs = [...document.querySelectorAll<HTMLButtonElement>(".gifProviderTabs button")];
	const pressed = () => tabs.map((tab) => `${tab.textContent} ${tab.ariaPressed}`);
	expect(pressed()).toEqual(["klipy true", "tenor false"]);
	tabs[1].click();
	expect(pressed()).toEqual(["klipy false", "tenor true"]);
});
